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
import { FormSlot } from './../src/slots/form-slot.entity.js';
import { SlotReservation } from './../src/slots/slot-reservation.entity.js';
import { User } from './../src/users/user.entity.js';

// 0번은 폼 작성자, 나머지는 학생
const IDS = Array.from({ length: 9 }, (_, i) => `98765600${i}`);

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

  const call = (
    method: 'get' | 'post' | 'put' | 'patch' | 'delete',
    path: string,
    i = 0,
  ) =>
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
        mine: false,
      },
      {
        slotId: later,
        startAt: '2030-01-01T01:00:00.000Z',
        endAt: '2030-01-01T02:00:00.000Z',
        capacity: 3,
        remaining: 3,
        mine: false,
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

  describe('예약', () => {
    // 앞의 테스트가 1번을 졸업생으로 바꿔 둔다
    beforeAll(() =>
      db
        .getRepository(User)
        .update({ datagsmId: In(IDS) }, { studentRole: 'GENERAL_STUDENT' }),
    );

    type Published = Awaited<ReturnType<typeof publish>>;

    const addSlot = async (
      { formId }: Published,
      from: string,
      to: string,
      capacity = 1,
    ): Promise<number> =>
      (
        await call('post', `/forms/${formId}/slots`)
          .send({ ...slot(from, to), capacity })
          .expect(201)
      ).body.data.slotId;

    const submit = ({ formId, questionId }: Published, i: number) =>
      call('post', `/forms/${formId}/responses`, i)
        .set('Idempotency-Key', randomUUID())
        .send({ version: 1, answers: [{ questionId, value: '답' }] })
        .expect(201);

    const reserve = ({ formId }: Published, slotId: number, i = 1) =>
      call('put', `/forms/${formId}/reservations/me`, i).send({ slotId });

    const cancel = ({ formId }: Published, i = 1) =>
      call('delete', `/forms/${formId}/reservations/me`, i);

    /** 학생 i에게 보이는 [잔여, 내 예약인지] */
    const seats = async ({ formId }: Published, i = 1) =>
      (
        await call('get', `/forms/${formId}/slots`, i).expect(200)
      ).body.data.map((s: { remaining: number; mine: boolean }) => [
        s.remaining,
        s.mine,
      ]);

    const code = (res: request.Response) => res.body.error.code;

    const start = (slotId: number) =>
      db.getRepository(FormSlot).update(slotId, {
        startAt: new Date('2020-01-01T00:00:00Z'),
        endAt: new Date('2020-01-01T01:00:00Z'),
      });

    it('제출한 학생만 예약하고, 꽉 찬 곳으로 바꾸면 기존 예약이 남는다', async () => {
      const form = await publish();
      const a = await addSlot(form, '09:00:00', '10:00:00');
      const b = await addSlot(form, '10:00:00', '11:00:00');
      expect(code(await reserve(form, a).expect(409))).toBe('NOT_SUBMITTED');
      await submit(form, 1);
      await submit(form, 2);
      await reserve(form, 4294967295).expect(404);
      await cancel(form).expect(404);

      const { body } = await reserve(form, a).expect(200);
      expect(body.data).toEqual({
        slotId: a,
        startAt: '2030-01-01T00:00:00.000Z',
        endAt: '2030-01-01T01:00:00.000Z',
      });
      await reserve(form, a).expect(200);
      await reserve(form, b, 2).expect(200);
      expect(code(await reserve(form, b).expect(409))).toBe('NO_CAPACITY');
      expect(await seats(form)).toEqual([
        [0, true],
        [0, false],
      ]);

      await cancel(form, 2).expect(204);
      await reserve(form, b).expect(200);
      expect(await seats(form)).toEqual([
        [1, false],
        [0, true],
      ]);
    });

    it('동시에 예약해도 정원을 넘지 않는다', async () => {
      const form = await publish();
      const slotId = await addSlot(form, '09:00:00', '10:00:00', 3);
      const students = IDS.map((_, i) => i).slice(1);
      await Promise.all(students.map((i) => submit(form, i)));
      const results = await Promise.all(
        students.map((i) => reserve(form, slotId, i)),
      );
      expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([
        200, 200, 200, 409, 409, 409, 409, 409,
      ]);
      expect(await db.getRepository(SlotReservation).countBy({ slotId })).toBe(
        3,
      );
    });

    it('한 학생이 동시에 여러 시간대를 예약해도 하나만 남는다', async () => {
      const form = await publish();
      const slots = [
        await addSlot(form, '09:00:00', '10:00:00'),
        await addSlot(form, '10:00:00', '11:00:00'),
        await addSlot(form, '11:00:00', '12:00:00'),
      ];
      await submit(form, 1);
      const results = await Promise.all(slots.map((s) => reserve(form, s)));
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(
        await db
          .getRepository(SlotReservation)
          .countBy({ formId: form.formId }),
      ).toBe(1);
    });

    it('제출을 취소하면 예약도 풀리고, 시작했거나 마감했으면 바꿀 수 없다', async () => {
      const form = await publish();
      const a = await addSlot(form, '09:00:00', '10:00:00');
      const b = await addSlot(form, '10:00:00', '11:00:00');
      const cancelResponse = () =>
        call('delete', `/forms/${form.formId}/responses/me`, 1);
      await submit(form, 1);
      await reserve(form, a).expect(200);
      await cancelResponse().expect(204);
      expect(await seats(form)).toEqual([
        [1, false],
        [1, false],
      ]);

      await submit(form, 1);
      await reserve(form, a).expect(200);
      await start(a);
      for (const res of [
        await reserve(form, b),
        await cancel(form),
        await cancelResponse(),
      ]) {
        expect(res.status).toBe(409);
        expect(code(res)).toBe('SLOT_STARTED');
      }
      await submit(form, 2);
      expect(code(await reserve(form, a, 2).expect(409))).toBe('SLOT_STARTED');
      await reserve(form, b, 2).expect(200);
      await form.status('CLOSE');
      await cancel(form, 2).expect(410);
      await reserve(form, b, 2).expect(410);
    });

    it('예약이 있는 슬롯은 시간 변경·삭제를 막고 정원은 예약 수까지만 줄인다', async () => {
      const form = await publish();
      const a = await addSlot(form, '09:00:00', '10:00:00', 3);
      const b = await addSlot(form, '10:00:00', '11:00:00');
      const put = (id: number, body: object, i = 0) =>
        call('put', `/forms/${form.formId}/slots/${id}`, i).send(body);
      const remove = (id: number, i = 0) =>
        call('delete', `/forms/${form.formId}/slots/${id}`, i);
      const at = (from: string, to: string, capacity: number) => ({
        ...slot(from, to),
        capacity,
      });
      for (const i of [1, 2]) {
        await submit(form, i);
        await reserve(form, a, i).expect(200);
      }

      const moved = await put(a, at('08:00:00', '09:00:00', 3)).expect(409);
      expect(code(moved)).toBe('SLOT_RESERVED');
      expect(code(await remove(a).expect(409))).toBe('SLOT_RESERVED');
      const small = await put(a, at('09:00:00', '10:00:00', 1)).expect(409);
      expect(code(small)).toBe('CAPACITY_BELOW_TAKEN');
      const { body } = await put(a, at('09:00:00', '10:00:00', 2)).expect(200);
      expect(body.data).toMatchObject({ slotId: a, capacity: 2, remaining: 0 });

      const overlap = await put(b, at('09:30:00', '11:00:00', 1)).expect(409);
      expect(code(overlap)).toBe('SLOT_OVERLAP');
      await put(b, at('10:30:00', '11:30:00', 1)).expect(200);
      await put(b, at('10:30:00', '11:30:00', 1), 1).expect(404);
      await remove(b, 1).expect(404);
      await remove(b).expect(204);
      await remove(b).expect(404);
    });

    it('예약자 목록은 소유자·결과 담당자만 보고, 예약이 있으면 익명으로 못 바꾼다', async () => {
      const form = await publish();
      const path = `/forms/${form.formId}/reservations`;
      const a = await addSlot(form, '09:00:00', '10:00:00');
      await submit(form, 1);
      await reserve(form, a).expect(200);

      const { body } = await call('get', path).expect(200);
      expect(body.data).toEqual([
        {
          slotId: a,
          startAt: '2030-01-01T00:00:00.000Z',
          endAt: '2030-01-01T01:00:00.000Z',
          respondent: { name: '슬롯학생1', studentNumber: 1101 },
        },
      ]);
      await call('get', path, 1).expect(404);
      const { id: userId } = await db
        .getRepository(User)
        .findOneByOrFail({ datagsmId: IDS[2] });
      await db
        .getRepository(FormMember)
        .insert({ formId: form.formId, userId, role: 'EDITOR' });
      await call('get', path, 2).expect(403);

      const { headers } = await call('get', `/forms/${form.formId}`);
      const res = await call('patch', `/forms/${form.formId}/settings`)
        .set('If-Match', headers.etag)
        .send({ anonymity: 'CREATOR_ANONYMOUS' })
        .expect(409);
      expect(code(res)).toBe('ANONYMITY_LOCKED');

      await db.getRepository(Form).delete(form.formId);
      expect(
        await db.getRepository(SlotReservation).countBy({ slotId: a }),
      ).toBe(0);
    });

    const review = ({ formId }: Published, responseId: string, body: object) =>
      call('post', `/forms/${formId}/applications/${responseId}/review`).send(
        body,
      );
    const REJECT = { decision: 'REJECT', reason: '서류 누락' };

    it('반려하면 예약이 풀리고, 다시 승인되기 전에는 예약할 수 없다', async () => {
      const form = await publish();
      const a = await addSlot(form, '09:00:00', '10:00:00');
      const { responseId } = (await submit(form, 1)).body.data;
      await reserve(form, a).expect(200);
      await review(form, responseId, REJECT).expect(200);
      expect(await seats(form)).toEqual([[1, false]]);
      const { body } = await call('get', '/notifications', 1).expect(200);
      expect(body.data[0].body).toContain('시간대 예약도 취소되었어요.');
      expect(code(await reserve(form, a).expect(409))).toBe(
        'APPLICATION_REJECTED',
      );

      await review(form, responseId, { decision: 'APPROVE' }).expect(200);
      await reserve(form, a).expect(200);
      await start(a);
      await review(form, responseId, REJECT).expect(200);
      expect(await seats(form)).toEqual([[0, true]]);
    });

    it('반려와 예약이 동시에 와도 반려된 신청의 예약은 남지 않는다', async () => {
      const form = await publish();
      const a = await addSlot(form, '09:00:00', '10:00:00', 8);
      const students = IDS.map((_, i) => i).slice(1);
      const ids: string[] = await Promise.all(
        students.map(async (i) => (await submit(form, i)).body.data.responseId),
      );
      const results = await Promise.all(
        students.flatMap((i, k) => [
          reserve(form, a, i),
          review(form, ids[k], REJECT),
        ]),
      );
      for (const [k, { status }] of results.entries()) {
        expect(k % 2 ? [200] : [200, 409]).toContain(status);
      }
      expect(
        await db.getRepository(SlotReservation).countBy({ slotId: a }),
      ).toBe(0);
    });

    it('익명 폼에서는 예약할 수 없다', async () => {
      const form = await publish({ anonymity: 'UNLINKED' });
      const a = await addSlot(form, '09:00:00', '10:00:00');
      await submit(form, 1);
      expect(code(await reserve(form, a).expect(403))).toBe('ANONYMOUS_FORM');
    });
  });
});
