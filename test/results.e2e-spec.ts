import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { DiscordLink } from './../src/discord/discord-link.entity.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { RosterStudent } from './../src/roster/roster-student.entity.js';
import { RosterSync } from './../src/roster/roster-sync.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const DATAGSM_ID = '987654361';
const LINKED_ID = '987654349';

describe('Results (e2e)', () => {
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
      email: 'results-e2e@gsm.hs.kr',
      status: 'ACTIVE' as const,
      objectType: 'STUDENT' as const,
      name: '결과학생1',
      studentRole: 'GENERAL_STUDENT' as const,
      studentNumber: 1102,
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
        name: `결과학생${grade}`,
        studentNumber: grade * 1000 + 102,
        grade,
        classNum: 1,
        active: true,
        syncedAt: new Date(),
      })),
    );
    studentIds = students.map((s) => s.id);
    // 아직 제출하지 않은 학생의 계정은 Discord를 연동했다
    const other = await db.getRepository(User).save({
      datagsmId: LINKED_ID,
      email: 'results-e2e-linked@gsm.hs.kr',
      status: 'ACTIVE' as const,
      name: '결과학생2',
      studentNumber: 2102,
      syncedAt: new Date(),
    });
    await db.getRepository(DiscordLink).insert({
      userId: other.id,
      discordId: LINKED_ID,
      linkedAt: new Date(),
    });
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
    await db.getRepository(User).delete({ datagsmId: LINKED_ID });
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

  const results = (formId: number, path: string) =>
    call('get', `/forms/${formId}/${path}`);

  it('실명 폼의 응답 표·통계·미제출자를 본다', async () => {
    const { formId, body } = await publish();
    await call('put', `/forms/${formId}/audience`)
      .send({ type: 'CUSTOM', studentIds })
      .expect(200);
    const { responseId } = (
      await submit(formId, randomUUID(), body).expect(201)
    ).body.data;

    const list = await results(formId, 'responses?keyword=답').expect(200);
    expect(list.body.meta.totalCount).toBe(1);
    expect(list.body.data[0]).toMatchObject({
      responseId,
      respondent: { name: '결과학생1', studentNumber: 1102 },
      answers: body.answers,
    });
    const none = await results(formId, 'responses?keyword=없음').expect(200);
    expect(none.body.data).toEqual([]);
    await results(formId, `responses/${responseId}`).expect(200);
    await results(formId, `responses/${'0'.repeat(64)}`).expect(404);

    const stats = await results(formId, 'statistics').expect(200);
    expect(stats.body.data).toMatchObject({
      totalResponses: 1,
      questions: [{ answeredCount: 1, hidden: true }],
    });
    const state = await results(formId, 'submission-status').expect(200);
    expect(state.body.data).toMatchObject({
      targetCount: 2,
      submittedCount: 1,
      notSubmittedCount: 1,
      discordLinkedCount: 1,
      notLinkedCount: 1,
      rosterStatus: 'VERIFIED',
    });
    const missing = await results(formId, 'non-submitters').expect(200);
    expect(missing.body.data).toMatchObject([
      { studentId: studentIds[1], discordLinked: true },
    ]);
    const filtered = await results(formId, 'non-submitters?grade=1');
    expect(filtered.body.data).toEqual([]);

    // 동기화가 실패해 명단이 오래됐으면 개인 명단은 막는다
    const failed = await db.getRepository(RosterSync).save({
      state: 'FAILED' as const,
      startedAt: new Date(),
      finishedAt: new Date(),
    });
    try {
      const blocked = await results(formId, 'non-submitters').expect(409);
      expect(blocked.body.error.code).toBe('ROSTER_UNVERIFIED');
      await results(formId, 'submission-status').expect(200);
    } finally {
      await db.getRepository(RosterSync).delete(failed.id);
    }
  });

  it('익명 폼은 응답자와 미제출자를 내지 않는다', async () => {
    const { formId, body } = await publish({
      anonymity: 'CREATOR_ANONYMOUS',
    });
    await submit(formId, randomUUID(), body).expect(201);
    const list = await results(formId, 'responses').expect(200);
    expect(list.body.data[0]).not.toHaveProperty('respondent');
    const byName = await results(formId, 'responses?keyword=결과학생');
    expect(byName.body.data).toEqual([]);
    const res = await results(formId, 'non-submitters').expect(403);
    expect(res.body.error.code).toBe('ANONYMOUS_FORM');
    // 대상을 낸 적 없는 한 명으로 좁혀도 제출 여부가 드러나지 않는다
    await call('put', `/forms/${formId}/audience`)
      .send({ type: 'CUSTOM', studentIds: [studentIds[1]] })
      .expect(200);
    const state = await results(formId, 'submission-status').expect(200);
    expect(state.body.data.submittedCount).toBe(1);
  });

  it('역할에 따라 막는다', async () => {
    const { formId } = await publish();
    const role = (value: 'EDITOR' | 'VIEWER') =>
      db.getRepository(FormMember).update({ formId }, { role: value });
    for (const value of ['EDITOR', 'VIEWER'] as const) {
      await role(value);
      await results(formId, 'statistics').expect(200);
      for (const path of ['responses', 'submission-status', 'non-submitters']) {
        await results(formId, path).expect(403);
      }
    }
    await db.getRepository(FormMember).delete({ formId });
    await results(formId, 'statistics').expect(404);
  });
});
