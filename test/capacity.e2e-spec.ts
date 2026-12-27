import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

// 0번은 폼 작성자, 나머지는 동시에 제출하는 학생
const IDS = Array.from({ length: 101 }, (_, i) => String(987655000 + i));

describe('Capacity (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let sids: string[];
  const formIds: number[] = [];

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.listen(0); // 동시 요청 100개가 서버 하나를 함께 쓰게 미리 연다
    db = app.get(DataSource);
    await db.getRepository(User).delete({ datagsmId: In(IDS) });
    const users = await db.getRepository(User).save(
      IDS.map((datagsmId, i) => ({
        datagsmId,
        email: `capacity-e2e-${i}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        name: `정원학생${i}`,
        studentRole: 'GENERAL_STUDENT' as const,
        studentNumber: 1101,
        grade: 1,
        classNum: 1,
        syncedAt: new Date(),
      })),
    );
    sids = users.map(() => randomBytes(32).toString('base64url'));
    await db.getRepository(Session).insert(
      users.map(({ id }, i) => ({
        tokenHash: createHash('sha256').update(sids[i]).digest('base64url'),
        userId: id,
        expiresAt: new Date(Date.now() + 120_000),
      })),
    );
  });

  afterAll(async () => {
    if (formIds.length) await db.getRepository(Form).delete(formIds);
    await db.getRepository(User).delete({ datagsmId: In(IDS) });
    await app.close();
  });

  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    i = 0,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sids[i]}`)
      .set('X-CSRF-Token', csrfToken(sids[i]));

  const publish = async () => {
    const formId: number = (
      await call('post', '/forms')
        .send({ title: '정원 폼', kind: 'APPLICATION' })
        .expect(201)
    ).body.data.id;
    formIds.push(formId);
    const { id: sectionId } = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    await call('post', `/forms/${formId}/questions`)
      .send({
        sectionId,
        type: 'SINGLE_CHOICE',
        title: '시간',
        order: 0,
        options: [{ label: 'A' }, { label: 'B' }],
      })
      .expect(201);
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PUBLISH' })
      .expect(200);
    const res = await call('get', `/forms/${formId}/respond`).expect(200);
    const [question] = res.body.data.questions;
    const optionId: string = question.options[0].id;
    const otherId: string = question.options[1].id;
    const submit = (i: number) =>
      call('post', `/forms/${formId}/responses`, i)
        .set('Idempotency-Key', randomUUID())
        .send({
          version: 1,
          answers: [{ questionId: question.id, value: optionId }],
        });
    const setCapacity = (body: object, i = 0) =>
      call('put', `/forms/${formId}/options/${optionId}/capacity`, i).send(
        body,
      );
    const view = async (i = 0) =>
      (await call('get', `/forms/${formId}/options/capacity`, i).expect(200))
        .body.data;
    const promote = (responseId: string, i = 0) =>
      call('post', `/forms/${formId}/responses/${responseId}/promote`, i);
    const status = (action: string) =>
      call('patch', `/forms/${formId}/status`).send({ action }).expect(200);
    const patch = async (path: string, body: object) => {
      const { headers } = await call('get', `/forms/${formId}`).expect(200);
      return call('patch', `/forms/${formId}${path}`)
        .set('If-Match', headers.etag)
        .send(body);
    };
    const mine = (method: 'put' | 'delete', i: number, value?: string) =>
      call(method, `/forms/${formId}/responses/me`, i).send(
        value && { answers: [{ questionId: question.id, value }] },
      );
    const review = (responseId: string, decision: 'APPROVE' | 'REJECT') =>
      call('post', `/forms/${formId}/applications/${responseId}/review`).send({
        decision,
        reason: '사유',
      });
    return {
      review,
      optionId,
      otherId,
      mine,
      questionId: question.id as number,
      submit,
      setCapacity,
      view,
      promote,
      status,
      patch,
    };
  };

  it('대기열을 끄면 동시에 제출해도 정원을 넘지 않는다', async () => {
    const { optionId, submit, setCapacity, view } = await publish();
    await setCapacity({ capacity: 5, waitlist: false }, 1).expect(404);
    const set = await setCapacity({ capacity: 5, waitlist: false }).expect(200);
    expect(set.body.data).toMatchObject({ capacity: 5, waitlist: false });
    const results = await Promise.all(
      IDS.slice(1).map((_, i) => submit(i + 1)),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(
      results.filter((r) => r.body.error?.code === 'NO_CAPACITY'),
    ).toHaveLength(95);
    expect(await view(1)).toEqual([
      expect.objectContaining({
        optionId,
        capacity: 5,
        waitlist: false,
        taken: 5,
        waiting: 0,
      }),
    ]);
  }, 60_000);

  it('대기열을 켜면 동시에 제출해도 정원만 확정되고 나머지는 순번을 받는다', async () => {
    const { submit, setCapacity, view } = await publish();
    await setCapacity({ capacity: 5 }).expect(200);
    const results = await Promise.all(
      IDS.slice(1).map((_, i) => submit(i + 1).expect(201)),
    );
    expect((await view())[0]).toMatchObject({
      waitlist: true,
      taken: 5,
      waiting: 95,
    });
    const numbers = results
      .map((r) => r.body.data.seats[0].waitingNumber as number | null)
      .filter((n) => n !== null)
      .sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 95 }, (_, i) => i + 1));
  }, 60_000);

  it('수정은 정원을 넘지 못하고, 취소하면 다음 대기자가 확정된다', async () => {
    const closed = await publish();
    await closed.patch('/settings', { allowEdit: true }).then((r) => {
      expect(r.status).toBe(200);
    });
    await closed.setCapacity({ capacity: 1, waitlist: false }).expect(200);
    await closed.submit(1).expect(201);
    await call('post', `/forms/${formIds.at(-1)}/responses`, 2)
      .set('Idempotency-Key', randomUUID())
      .send({
        version: 1,
        answers: [{ questionId: closed.questionId, value: closed.otherId }],
      })
      .expect(201);
    const full = await closed.mine('put', 2, closed.optionId).expect(409);
    expect(full.body.error.code).toBe('NO_CAPACITY');
    await closed.mine('put', 1, closed.optionId).expect(200);
    await closed.mine('delete', 1).expect(204);
    await closed.mine('put', 2, closed.optionId).expect(200);

    const open = await publish();
    await open.patch('/settings', { allowEdit: true });
    await open.setCapacity({ capacity: 1 }).expect(200);
    await open.submit(1).expect(201);
    await open.submit(2).expect(201);
    // 다른 선택지로 갔다가 돌아오면 대기 줄 뒤에 선다
    await open.mine('put', 1, open.otherId).expect(200);
    await open.mine('put', 1, open.optionId).expect(200);
    expect((await open.view(1))[0].mine).toEqual({
      status: 'WAITING',
      waitingNumber: 1,
    });
    await open.mine('delete', 2).expect(204);
    expect((await open.view(1))[0].mine.status).toBe('CONFIRMED');
  });

  it('반려하면 자리가 비고, 다시 승인해 남을 밀어낼 수는 없다', async () => {
    const open = await publish();
    await open.setCapacity({ capacity: 1 }).expect(200);
    const first = (await open.submit(1).expect(201)).body.data.responseId;
    await open.submit(2).expect(201);
    await open.review(first, 'REJECT').expect(200);
    expect((await open.view(2))[0]).toMatchObject({
      taken: 1,
      waiting: 0,
      mine: { status: 'CONFIRMED' },
    });
    expect((await open.view(1))[0].mine).toBeNull();
    expect((await open.promote(first).expect(200)).body.data).toEqual({
      status: 'REJECTED',
    });
    const full = await open.review(first, 'APPROVE').expect(409);
    expect(full.body.error.code).toBe('NO_CAPACITY');
    await open.setCapacity({ capacity: 2 }).expect(200);
    await open.review(first, 'APPROVE').expect(200);

    const closed = await publish();
    await closed.setCapacity({ capacity: 1, waitlist: false }).expect(200);
    const gone = (await closed.submit(1).expect(201)).body.data.responseId;
    await closed.review(gone, 'REJECT').expect(200);
    await closed.submit(2).expect(201);
    await closed.review(gone, 'APPROVE').expect(409);
  });

  it('유형을 바꾼 선택지의 정원은 적용하지 않는다', async () => {
    const { questionId, submit, setCapacity, view, status, patch } =
      await publish();
    await setCapacity({ capacity: 1, waitlist: false }).expect(200);
    await submit(1).expect(201);
    await submit(2).expect(409);
    await status('PAUSE');
    expect(
      (await patch(`/questions/${questionId}`, { type: 'RANKING' })).status,
    ).toBe(200);
    await status('RESUME');
    expect(await view()).toEqual([]);
    const { body } = await call(
      'get',
      `/forms/${formIds.at(-1)}/respond`,
      2,
    ).expect(200);
    const { options } = body.data.questions[0];
    await call('post', `/forms/${formIds.at(-1)}/responses`, 2)
      .set('Idempotency-Key', randomUUID())
      .send({
        version: 2,
        answers: [
          { questionId, value: options.map((o: { id: string }) => o.id) },
        ],
      })
      .expect(201);
  });

  it('정원은 실명 폼에만 둔다', async () => {
    const named = await publish();
    await named.setCapacity({ capacity: 1 }).expect(200);
    const locked = await named.patch('/settings', { anonymity: 'UNLINKED' });
    expect(locked.body.error.code).toBe('ANONYMITY_LOCKED');

    const anonymous = await publish();
    const changed = await anonymous.patch('/settings', {
      anonymity: 'UNLINKED',
    });
    expect(changed.status).toBe(200);
    const denied = await anonymous.setCapacity({ capacity: 1 }).expect(403);
    expect(denied.body.error.code).toBe('ANONYMOUS_FORM');
  });

  it('대기열은 제출 순서로 확정되고 정원을 늘리면 승격한다', async () => {
    const { submit, setCapacity, view, promote, status } = await publish();
    const first = (await submit(1).expect(201)).body.data.responseId;
    const second = (await submit(2).expect(201)).body.data.responseId;
    // 처음 설정할 때도 이미 고른 사람보다 적게는 안 된다
    const low = await setCapacity({ capacity: 1 }).expect(409);
    expect(low.body.error.code).toBe('CAPACITY_BELOW_TAKEN');
    await setCapacity({ capacity: 2 }).expect(200);
    const { responseId: third, seats } = (await submit(3).expect(201)).body
      .data;
    expect(seats).toEqual([
      expect.objectContaining({ status: 'WAITING', waitingNumber: 1 }),
    ]);
    expect((await view())[0]).toMatchObject({ taken: 2, waiting: 1 });
    await setCapacity({ capacity: 1 }).expect(409);
    await promote(third, 1).expect(404);
    await promote(first).expect(200);
    await promote(second).expect(200);
    const full = await promote(third).expect(409);
    expect(full.body.error.code).toBe('NO_CAPACITY');
    await setCapacity({ capacity: 3 }).expect(200);
    expect((await promote(third).expect(200)).body.data).toEqual({
      status: 'CONFIRMED',
    });
    // 마감 뒤에도 낸 사람은 자기 자리를 본다
    await status('CLOSE');
    expect((await view(3))[0].mine).toEqual({
      status: 'CONFIRMED',
      waitingNumber: null,
    });
  });
});
