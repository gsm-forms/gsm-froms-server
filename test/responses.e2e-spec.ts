import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { FormResponse } from './../src/responses/form-response.entity.js';
import { RosterStudent } from './../src/roster/roster-student.entity.js';
import { RosterSync } from './../src/roster/roster-sync.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const DATAGSM_ID = '987654351';

describe('Responses (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let sid: string;
  let studentIds: number[];
  let syncId: number;
  const formIds: number[] = [];

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    db = app.get(DataSource);
    await db.getRepository(User).delete({ datagsmId: DATAGSM_ID });
    const { id } = await db.getRepository(User).save({
      datagsmId: DATAGSM_ID,
      email: 'responses-e2e@gsm.hs.kr',
      status: 'ACTIVE' as const,
      objectType: 'STUDENT' as const,
      name: '응답학생1',
      studentRole: 'GENERAL_STUDENT' as const,
      studentNumber: 1101,
      grade: 1,
      classNum: 1,
      syncedAt: new Date(),
    });
    sid = randomBytes(32).toString('base64url');
    await db.getRepository(Session).insert({
      tokenHash: createHash('sha256').update(sid).digest('base64url'),
      userId: id,
      expiresAt: new Date(Date.now() + 60_000),
    });
    const students = await db.getRepository(RosterStudent).save(
      [1, 2].map((grade) => ({
        datagsmId: String(Number(DATAGSM_ID) + grade),
        name: `응답학생${grade}`,
        studentNumber: grade * 1000 + 101,
        grade,
        classNum: 1,
        active: true,
        syncedAt: new Date(),
      })),
    );
    studentIds = students.map((s) => s.id);
    ({ id: syncId } = await db.getRepository(RosterSync).save({
      state: 'SUCCEEDED' as const,
      startedAt: new Date(),
      finishedAt: new Date(),
    }));
  });

  afterAll(async () => {
    if (formIds.length) await db.getRepository(Form).delete(formIds);
    await db.getRepository(RosterStudent).delete(studentIds);
    await db.getRepository(RosterSync).delete(syncId);
    await db.getRepository(User).delete({ datagsmId: DATAGSM_ID });
    await app.close();
  });

  const call = (
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));

  const createForm = async () => {
    const form = (
      await call('post', '/forms').send({ title: '게시 폼' }).expect(201)
    ).body.data;
    formIds.push(form.id);
    return form.id as number;
  };
  const addQuestion = async (formId: number, title: string) => {
    const { id: sectionId } = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    await call('post', `/forms/${formId}/questions`)
      .send({ sectionId, type: 'SHORT_TEXT', title, order: 0 })
      .expect(201);
  };
  const status = (formId: number, body: object) =>
    call('patch', `/forms/${formId}/status`).send(body);

  const submit = (formId: number, key: string, body: object) =>
    call('post', `/forms/${formId}/responses`)
      .set('Idempotency-Key', key)
      .send(body);
  const publish = async (settings?: object) => {
    const formId = await createForm();
    await addQuestion(formId, '질문');
    if (settings) {
      const detail = await call('get', `/forms/${formId}`).expect(200);
      await call('patch', `/forms/${formId}/settings`)
        .set('If-Match', detail.headers.etag)
        .send(settings)
        .expect(200);
    }
    await status(formId, { action: 'PUBLISH' }).expect(200);
    const res = await call('get', `/forms/${formId}/respond`).expect(200);
    const questionId: number = res.body.data.questions[0].id;
    return {
      formId,
      body: { version: 1, answers: [{ questionId, value: '답' }] },
    };
  };

  it('조회하고 한 번만 제출한다', async () => {
    const { formId, body } = await publish();
    const key = randomUUID();
    await call('post', `/forms/${formId}/responses`).send(body).expect(400);
    const missing = await submit(formId, key, {
      version: 1,
      answers: [{ questionId: 4294967295, value: 'x' }],
    });
    expect(missing.status).toBe(400);
    expect(missing.body.error.details).toHaveLength(1);
    await submit(formId, key, { ...body, version: 2 }).expect(409);

    // 같은 키의 동시 요청은 같은 결과를 받는다
    const [a, b] = await Promise.all([
      submit(formId, key, body),
      submit(formId, key, body),
    ]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(b.body.data).toEqual(a.body.data);
    expect((await submit(formId, key, body)).body.data).toEqual(a.body.data);
    const reused = await submit(formId, key, { ...body, answers: [] });
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const again = await submit(formId, randomUUID(), body).expect(409);
    expect(again.body.error.code).toBe('ALREADY_SUBMITTED');

    // 이미 낸 사람은 버전이나 답이 틀려도 ALREADY_SUBMITTED
    const stale = await submit(formId, randomUUID(), { ...body, version: 9 });
    expect(stale.body.error.code).toBe('ALREADY_SUBMITTED');

    const mine = await call('get', `/forms/${formId}/respond`).expect(200);
    expect(mine.body.data).toMatchObject({
      submitted: true,
      myResponseId: a.body.data.responseId,
      respondent: { name: '응답학생1', studentNumber: 1101 },
    });
    const list = await call('get', '/forms?size=100').expect(200);
    expect(
      list.body.data.find((f: { id: number }) => f.id === formId).responseCount,
    ).toBe(1);
    const versions = await call('get', `/forms/${formId}/versions`);
    expect(versions.body.data[0].responseCount).toBe(1);
    const preview = await call(
      'get',
      `/forms/${formId}/audience/preview?type=GRADE&grades=2`,
    ).expect(200);
    expect(preview.body.data.alreadySubmittedRemoved).toBe(1);
    // 명단을 못 보는 편집자에게는 제출 여부를 짐작할 수 있는 값을 주지 않는다
    const member = db.getRepository(FormMember);
    await member.update({ formId }, { role: 'EDITOR' });
    const asEditor = await call(
      'get',
      `/forms/${formId}/audience/preview?type=GRADE&grades=2`,
    ).expect(200);
    expect(asEditor.body.data.alreadySubmittedRemoved).toBeNull();
    await member.update({ formId }, { role: 'OWNER' });

    await status(formId, { action: 'CLOSE' }).expect(200);
    await call('get', `/forms/${formId}/respond`).expect(410);
    await submit(formId, key, body).expect(201);
    await submit(formId, randomUUID(), body).expect(410);
    const removed = await call('delete', `/forms/${formId}`).expect(409);
    expect(removed.body.error.code).toBe('HAS_RESPONSES');
  });

  it('익명 비연결 폼은 응답에 응답자를 남기지 않는다', async () => {
    const { formId, body } = await publish({ anonymity: 'UNLINKED' });
    const res = await submit(formId, randomUUID(), body).expect(201);
    const row = await db
      .getRepository(FormResponse)
      .findOneByOrFail({ id: res.body.data.responseId });
    expect(row.respondentId).toBeNull();
    const after = await call('get', `/forms/${formId}/respond`).expect(200);
    expect(after.body.data.submitted).toBe(true);
    expect(after.body.data.myResponseId).toBeUndefined();
    await submit(formId, randomUUID(), body).expect(409);
  });

  it('대상이 아니거나 열리지 않은 폼은 응답할 수 없다', async () => {
    const draft = await createForm();
    await call('get', `/forms/${draft}/respond`).expect(404);

    const { formId, body } = await publish();
    await call('put', `/forms/${formId}/audience`)
      .send({ type: 'GRADE', grades: [2] })
      .expect(200);
    const res = await submit(formId, randomUUID(), body).expect(403);
    expect(res.body.error.code).toBe('NOT_ELIGIBLE');
    await status(formId, { action: 'PAUSE' }).expect(200);
    await call('get', `/forms/${formId}/respond`).expect(423);
  });
});
