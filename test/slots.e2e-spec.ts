import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

// 0번은 폼 작성자, 1번은 학생
const IDS = ['987656000', '987656001'];

describe('Slots (e2e)', () => {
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
    await app.listen(0);
    db = app.get(DataSource);
    await db.getRepository(User).delete({ datagsmId: In(IDS) });
    const users = await db.getRepository(User).save(
      IDS.map((datagsmId, i) => ({
        datagsmId,
        email: `slots-e2e-${i}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        name: `슬롯학생${i}`,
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

  const call = (method: 'get' | 'post' | 'patch', path: string, i = 0) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sids[i]}`)
      .set('X-CSRF-Token', csrfToken(sids[i]));

  const createForm = async () => {
    const formId: number = (
      await call('post', '/forms').send({ title: '슬롯 폼' }).expect(201)
    ).body.data.id;
    formIds.push(formId);
    return formId;
  };

  const slot = (from: string, to: string) => ({
    startAt: `2030-01-01T${from}+09:00`,
    endAt: `2030-01-01T${to}+09:00`,
    capacity: 3,
  });

  it('겹치는 슬롯은 409, 맞닿은 슬롯은 허용하고 시작 순으로 준다', async () => {
    const formId = await createForm();
    const create = (body: object, i = 0) =>
      call('post', `/forms/${formId}/slots`, i).send(body);

    const later = (await create(slot('10:00:00', '11:00:00')).expect(201)).body
      .data.slotId;
    const earlier = (await create(slot('09:00:00', '10:00:00')).expect(201))
      .body.data.slotId;
    for (const [from, to] of [
      ['09:30:00', '10:30:00'],
      ['10:15:00', '10:45:00'],
      ['08:00:00', '12:00:00'],
      ['10:00:00', '11:00:00'],
    ]) {
      const res = await create(slot(from, to)).expect(409);
      expect(res.body.error.code).toBe('SLOT_OVERLAP');
    }
    await create(slot('12:00:00', '12:00:00')).expect(400);
    await create(slot('12:00:00.500', '13:00:00')).expect(400);
    await create({
      ...slot('12:00:00', '13:00:00'),
      endAt: '9999-12-31T23:59:59-09:00',
    }).expect(400);
    // 멤버가 아니면 만들 수 없고, 게시 전에는 목록도 보이지 않는다
    await create(slot('13:00:00', '14:00:00'), 1).expect(404);
    await call('get', `/forms/${formId}/slots`, 1).expect(404);

    const { body } = await call('get', `/forms/${formId}/slots`).expect(200);
    expect(body.data).toEqual([
      {
        slotId: earlier,
        startAt: '2030-01-01T00:00:00.000Z',
        endAt: '2030-01-01T01:00:00.000Z',
        capacity: 3,
        remaining: 3,
      },
      {
        slotId: later,
        startAt: '2030-01-01T01:00:00.000Z',
        endAt: '2030-01-01T02:00:00.000Z',
        capacity: 3,
        remaining: 3,
      },
    ]);
  });

  it('동시에 만든 겹치는 슬롯은 하나만 저장한다', async () => {
    const formId = await createForm();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        call('post', `/forms/${formId}/slots`).send(
          slot('09:00:00', '10:00:00'),
        ),
      ),
    );
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201,
      ...Array<number>(9).fill(409),
    ]);
  });

  it('게시한 폼은 응답 대상 학생도 조회하고, 만들 수는 없다', async () => {
    const formId = await createForm();
    const { id: sectionId } = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    await call('post', `/forms/${formId}/questions`)
      .send({ sectionId, type: 'SHORT_TEXT', title: '이름', order: 0 })
      .expect(201);
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PUBLISH' })
      .expect(200);

    await call('get', `/forms/${formId}/slots`, 1).expect(200);
    await call('post', `/forms/${formId}/slots`, 1)
      .send(slot('09:00:00', '10:00:00'))
      .expect(404);
  });

  const publish = async (settings?: object) => {
    const formId = await createForm();
    const { id: sectionId } = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    const { id: questionId } = (
      await call('post', `/forms/${formId}/questions`)
        .send({ sectionId, type: 'SHORT_TEXT', title: '이름', order: 0 })
        .expect(201)
    ).body.data;
    if (settings) {
      const { headers } = await call('get', `/forms/${formId}`).expect(200);
      await call('patch', `/forms/${formId}/settings`)
        .set('If-Match', headers.etag)
        .send(settings)
        .expect(200);
    }
    const status = (action: string) =>
      call('patch', `/forms/${formId}/status`).send({ action }).expect(200);
    await status('PUBLISH');
    return { formId, questionId, status };
  };

  it('익명 비연결 폼에 낸 학생은 마감 뒤에도 조회한다', async () => {
    const anon = await publish({ anonymity: 'UNLINKED' });
    const other = await publish();
    await call('post', `/forms/${anon.formId}/responses`, 1)
      .set('Idempotency-Key', randomUUID())
      .send({
        version: 1,
        answers: [{ questionId: anon.questionId, value: '답' }],
      })
      .expect(201);
    await anon.status('CLOSE');
    await other.status('CLOSE');

    await call('get', `/forms/${anon.formId}/slots`, 1).expect(200);
    await call('get', `/forms/${other.formId}/slots`, 1).expect(410);
  });

  it('VIEWER는 조회만 하고, 졸업한 공동작업자는 조회도 못 한다', async () => {
    const formId = await createForm();
    const users = db.getRepository(User);
    const { id: userId } = await users.findOneByOrFail({ datagsmId: IDS[1] });
    await db
      .getRepository(FormMember)
      .insert({ formId, userId, role: 'VIEWER' });

    await call('get', `/forms/${formId}/slots`, 1).expect(200);
    await call('post', `/forms/${formId}/slots`, 1)
      .send(slot('09:00:00', '10:00:00'))
      .expect(403);

    await users.update(userId, { studentRole: 'GRADUATE' });
    const res = await call('get', `/forms/${formId}/slots`, 1).expect(403);
    expect(res.body.error.code).toBe('NOT_ELIGIBLE');
  });
});
