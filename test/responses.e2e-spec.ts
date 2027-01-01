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
import { ResponsesService } from './../src/responses/responses.service.js';
import { RosterStudent } from './../src/roster/roster-student.entity.js';
import { RosterSync } from './../src/roster/roster-sync.entity.js';
import { PublishingService } from './../src/publishing/publishing.service.js';
import { FormReport } from './../src/reports/form-report.entity.js';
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

  it('명세가 허용하는 크기의 본문은 받고, 넘으면 PAYLOAD_TOO_LARGE', async () => {
    const answers = Array.from({ length: 200 }, (_, i) => ({
      questionId: i + 1,
      value: '\u0001'.repeat(5000), // JSON에서 글자당 6바이트인 최악의 경우
    }));
    const missing = '/forms/4294967295';
    for (const req of [
      call('put', `${missing}/respond/draft`).send({
        answers,
        baseDraftVersion: 0,
      }),
      call('post', `${missing}/responses`)
        .set('Idempotency-Key', randomUUID())
        .send({ version: 1, answers }),
      call('put', `${missing}/responses/me`).send({ answers }),
      call('post', `${missing}/preview/responses`).send({
        version: 1,
        answers,
      }),
    ]) {
      // 파싱과 검증을 통과해 폼 조회까지 간다
      expect((await req).status).toBe(404);
    }
    const big = { title: 'x'.repeat(7 * 1024 * 1024) };
    for (const req of [
      call('put', `${missing}/respond/draft`).send(big),
      // 다른 경로는 기본 한도 그대로
      call('post', '/forms').send({ title: 'x'.repeat(200 * 1024) }),
    ]) {
      const res = await req.expect(413);
      expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    }
  });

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
    const closed = await call('get', `/forms/${formId}/respond`).expect(410);
    expect(closed.body.error.details).toEqual({
      title: expect.any(String),
      closeAt: expect.any(String),
    });
    // 손으로 마감한 시각이다. 예정 시각을 나중에 바꿔도 그대로다
    await db
      .getRepository(Form)
      .update(formId, { closeAt: new Date(Date.now() - 1) });
    const later = await call('get', `/forms/${formId}/respond`).expect(410);
    expect(later.body.error.details).toEqual(closed.body.error.details);
    await submit(formId, key, body).expect(201);
    await submit(formId, randomUUID(), body).expect(410);
    const removed = await call('delete', `/forms/${formId}`).expect(409);
    expect(removed.body.error.code).toBe('HAS_RESPONSES');
  });

  it('프로필의 학번·이름이 옛 값이어도 DataGSM 학생 id로 대상을 확인한다', async () => {
    const { formId, body } = await publish();
    await call('put', `/forms/${formId}/audience`)
      .send({ type: 'CUSTOM', studentIds: [studentIds[0]] })
      .expect(200);
    const users = db.getRepository(User);
    const me = { datagsmId: DATAGSM_ID };
    const stale = { studentNumber: 3999, name: '옛이름' };
    // id가 다르면 학번+이름이 맞아도 그 학생이 아니다
    await users.update(me, { datagsmStudentId: '1' });
    await call('get', `/forms/${formId}/respond`).expect(403);
    await users.update(me, {
      ...stale,
      datagsmStudentId: String(Number(DATAGSM_ID) + 1),
    });
    await submit(formId, randomUUID(), body).expect(201);
    // 제출자 집계도 id로 잇는다
    const preview = await call(
      'get',
      `/forms/${formId}/audience/preview?type=GRADE&grades=2`,
    ).expect(200);
    expect(preview.body.data.alreadySubmittedRemoved).toBe(1);
    await users.update(me, {
      studentNumber: 1101,
      name: '응답학생1',
      datagsmStudentId: null,
    });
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
    expect(res.body.error.details).toEqual({ title: expect.any(String) });
    await status(formId, { action: 'PAUSE' }).expect(200);
    const paused = await call('get', `/forms/${formId}/respond`).expect(423);
    expect(paused.body.error).toMatchObject({
      code: 'FORM_PAUSED',
      details: { title: expect.any(String) },
    });
  });

  it('명단에서 빠진 학생은 전체 대상 폼에도 응답할 수 없다', async () => {
    const { formId, body } = await publish({ visibility: 'LISTED' });
    const students = db.getRepository(RosterStudent);
    await students.update(studentIds[0], { active: false });
    try {
      for (const res of [
        await call('get', `/forms/${formId}/respond`),
        await submit(formId, randomUUID(), body),
      ]) {
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('NOT_ELIGIBLE');
      }
      const listed = await call('get', '/forms/listed?size=100').expect(200);
      expect(listed.body.data).toEqual([]);
    } finally {
      await students.update(studentIds[0], { active: true });
    }
    await submit(formId, randomUUID(), body).expect(201);

    const mine = `/forms/${formId}/responses/me`;
    await students.update(studentIds[0], { active: false });
    try {
      const res = await call('delete', mine).expect(403);
      expect(res.body.error.code).toBe('NOT_ELIGIBLE');
    } finally {
      await students.update(studentIds[0], { active: true });
    }
    await call('delete', mine).expect(204);
  });

  it('게시 예정·예정 마감·신고 정지는 안내가 다르다', async () => {
    const { formId } = await publish();
    const forms = db.getRepository(Form);
    const read = async (code: number) =>
      (await call('get', `/forms/${formId}/respond`).expect(code)).body.error;

    const openAt = new Date(Date.now() + 3_600_000);
    await forms.update(formId, { status: 'SCHEDULED', openAt });
    expect(await read(423)).toMatchObject({
      code: 'FORM_NOT_OPEN',
      details: {
        title: expect.any(String),
        openAt: openAt.toISOString(),
        closeAt: null,
      },
    });

    const closeAt = new Date(Date.now() - 1000);
    await forms.update(formId, { status: 'PUBLISHED', openAt: null, closeAt });
    expect((await read(410)).details.closeAt).toBe(closeAt.toISOString());
    await app.get(PublishingService).applySchedule();
    expect((await read(410)).details.closeAt).toBe(closeAt.toISOString());

    await forms.update(formId, {
      status: 'PAUSED',
      closeAt: null,
      closedAt: null,
    });
    await db
      .getRepository(FormReport)
      .save({ formId, reason: 'PRIVACY', status: 'SUSPENDED' });
    const suspended = await read(423);
    expect(suspended.code).toBe('FORM_SUSPENDED');
    expect(suspended.details).toBeUndefined();
  });

  it('목록에는 내가 대상인 LISTED 폼 중 응답 받는 것만 나온다', async () => {
    const forms = db.getRepository(Form);
    const listed = async () => {
      const { formId, body } = await publish();
      await forms.update(formId, { visibility: 'LISTED' });
      return { formId, body };
    };
    const open = await listed();
    const link = await publish();
    const paused = await listed();
    await status(paused.formId, { action: 'PAUSE' }).expect(200);
    const ended = await listed();
    await forms.update(ended.formId, { closeAt: new Date(Date.now() - 1000) });
    const others = await listed();
    await call('put', `/forms/${others.formId}/audience`)
      .send({ type: 'GRADE', grades: [2] })
      .expect(200);
    const mine = await listed();
    await call('put', `/forms/${mine.formId}/audience`)
      .send({ type: 'CUSTOM', studentIds: [studentIds[0]] })
      .expect(200);

    const read = async () => {
      const res = await call('get', '/forms/listed?size=100').expect(200);
      const ids = [open, link, paused, ended, others, mine].map(
        (f) => f.formId,
      );
      return (res.body.data as { id: number }[]).filter((f) =>
        ids.includes(f.id),
      );
    };
    await forms.update(open.formId, { title: '고치는 중' });
    expect(await read()).toEqual([
      expect.objectContaining({ id: mine.formId, submitted: false }),
      {
        id: open.formId,
        title: expect.not.stringMatching('고치는 중'),
        kind: 'SURVEY',
        voteMode: false,
        closeAt: null,
        submitted: false,
      },
    ]);
    await submit(open.formId, randomUUID(), open.body).expect(201);
    expect((await read())[1]).toMatchObject({ submitted: true });

    const page = await call('get', '/forms/listed?size=1').expect(200);
    expect(page.body.data).toHaveLength(1);
    expect(page.body.meta.totalCount).toBeGreaterThanOrEqual(2);

    // 게시 예정은 열리기 전에는 빠지고, 예약 작업이 돌기 전이라도 시각이 지나면 나온다
    const openIds = async () => (await read()).map((f) => f.id);
    const schedule = (openAt: Date) =>
      forms.update(open.formId, { status: 'SCHEDULED', openAt });
    await schedule(new Date(Date.now() + 3_600_000));
    expect(await openIds()).not.toContain(open.formId);
    await schedule(new Date(Date.now() - 1000));
    expect(await openIds()).toContain(open.formId);

    // 응답 자격이 없으면 빈 목록
    const users = db.getRepository(User);
    const me = { datagsmId: DATAGSM_ID };
    const { objectType } = await users.findOneByOrFail(me);
    await users.update(me, { objectType: 'TEACHER' });
    const ineligible = await call('get', '/forms/listed').expect(200);
    await users.update(me, { objectType });
    expect(ineligible.body).toMatchObject({
      data: [],
      meta: { totalCount: 0 },
    });
  });

  it('임시 저장은 버전이 맞아야 하고, 제출하면 사라진다', async () => {
    const { formId, body } = await publish();
    const path = `/forms/${formId}/respond/draft`;
    const save = (baseDraftVersion: number) =>
      call('put', path).send({ answers: body.answers, baseDraftVersion });
    await call('get', path).expect(404);
    // 동시에 처음 저장하면 하나만 성공한다
    const [a, b] = await Promise.all([save(0), save(0)]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 409]);
    const first: number = (a.status === 200 ? a : b).body.data.draftVersion;
    await save(first).expect(200);
    const stale = await save(first).expect(409);
    expect(stale.body.error.code).toBe('DRAFT_CONFLICT');
    const found = await call('get', path).expect(200);
    expect(found.body.data).toMatchObject({
      answers: body.answers,
      draftVersion: first + 1,
    });

    // 14일이 지난 것은 없는 것으로 보고 새로 저장할 수 있다
    await db.query('UPDATE form_drafts SET savedAt = ? WHERE formId = ?', [
      new Date(Date.now() - 15 * 24 * 60 * 60 * 1000),
      formId,
    ]);
    await call('get', path).expect(404);
    await save(first + 1).expect(409);
    // 새로 만든 임시 저장을 오래된 탭의 버전으로 덮어쓸 수 없다
    await save(0).expect(200);
    await save(first).expect(409);
    await save(first + 1).expect(409);

    // 정리 작업은 만료된 것만 지운다
    const other = await publish();
    await call('put', `/forms/${other.formId}/respond/draft`)
      .send({ answers: other.body.answers, baseDraftVersion: 0 })
      .expect(200);
    await db.query('UPDATE form_drafts SET savedAt = ? WHERE formId = ?', [
      new Date(Date.now() - 15 * 24 * 60 * 60 * 1000),
      other.formId,
    ]);
    await app.get(ResponsesService).deleteExpiredDrafts();
    const left = await db.query(
      'SELECT formId FROM form_drafts WHERE formId IN (?, ?)',
      [formId, other.formId],
    );
    expect(left).toEqual([{ formId }]);

    await submit(formId, randomUUID(), body).expect(201);
    await call('get', path).expect(404);
    await save(0).expect(409);
  });

  it('내 제출을 조회·수정·취소한다', async () => {
    const { formId, body } = await publish({ allowEdit: true });
    const path = `/forms/${formId}/responses/me`;
    await call('get', path).expect(404);
    const key = randomUUID();
    const receipt = await submit(formId, key, body).expect(201);
    const { responseId } = receipt.body.data;
    const answers = [{ ...body.answers[0], value: '고친 답' }];
    await call('put', path).send({ answers }).expect(200);
    const mine = await call('get', path).expect(200);
    expect(mine.body.data).toMatchObject({
      responseId,
      answers,
      history: [{ answers: body.answers }],
      receipt: receipt.body.data.receipt,
      allowEdit: true,
      editUntil: null,
    });
    const list = await call('get', '/responses/me?size=100').expect(200);
    expect(list.body.data).toContainEqual(
      expect.objectContaining({
        responseId,
        formId,
        formTitle: '게시 폼',
        status: 'PUBLISHED',
        closeAt: null,
        owner: { name: expect.any(String) },
      }),
    );

    await call('delete', path).expect(204);
    await call('get', path).expect(404);
    await call('delete', path).expect(404);
    // 늦게 온 같은 키의 재시도가 취소한 제출을 되살리지 않는다
    const late = await submit(formId, key, body).expect(409);
    expect(late.body.error.code).toBe('RESPONSE_CANCELED');
    await submit(formId, randomUUID(), body).expect(201);
    await status(formId, { action: 'CLOSE' }).expect(200);
    // 마감 예정이 없어도 손으로 마감한 시각이 보인다
    const after = await call('get', '/responses/me?size=100').expect(200);
    expect(after.body.data).toContainEqual(
      expect.objectContaining({
        formId,
        status: 'CLOSED',
        closeAt: expect.any(String),
      }),
    );
    await call('put', path).send({ answers }).expect(410);
    await call('delete', path).expect(410);
    const closed = await call('get', path).expect(200);
    expect(closed.body.data).toMatchObject({
      title: '게시 폼',
      sections: [expect.anything()],
      questions: [{ id: body.answers[0].questionId }],
      logic: [],
    });
  });

  it('내 제출함에는 게시한 제목만 보인다', async () => {
    const { formId, body } = await publish();
    await submit(formId, randomUUID(), body).expect(201);
    // 게시하지 않은 제목은 응답자에게 보이지 않는다
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PAUSE' })
      .expect(200);
    const { headers } = await call('get', `/forms/${formId}`).expect(200);
    await call('patch', `/forms/${formId}`)
      .set('If-Match', headers.etag)
      .send({ title: '몰래 고친 제목' })
      .expect(200);
    const list = await call('get', '/responses/me?size=100').expect(200);
    expect(list.body.data).toContainEqual(
      expect.objectContaining({ formId, formTitle: '게시 폼' }),
    );
  });

  it('수정을 허용하지 않거나 익명 비연결이면 고칠 수 없다', async () => {
    const locked = await publish();
    await submit(locked.formId, randomUUID(), locked.body).expect(201);
    const denied = await call('put', `/forms/${locked.formId}/responses/me`)
      .send({ answers: locked.body.answers })
      .expect(403);
    expect(denied.body.error.code).toBe('EDIT_NOT_ALLOWED');
    // 마감 전에는 취소하고 다시 낼 수 있다
    await call('delete', `/forms/${locked.formId}/responses/me`).expect(204);
    await submit(locked.formId, randomUUID(), locked.body).expect(201);

    const anon = await publish({ anonymity: 'UNLINKED', allowEdit: true });
    await submit(anon.formId, randomUUID(), anon.body).expect(201);
    const path = `/forms/${anon.formId}/responses/me`;
    await call('get', path).expect(404);
    await call('put', path).send({ answers: anon.body.answers }).expect(403);
    await call('delete', path).expect(403);
    await status(anon.formId, { action: 'CLOSE' }).expect(200);
    await call('delete', path).expect(410);
  });

  it('다시 게시한 폼은 최신 버전으로 수정한다', async () => {
    const { formId, body } = await publish({ allowEdit: true });
    await submit(formId, randomUUID(), body).expect(201);
    await status(formId, { action: 'PAUSE' }).expect(200);
    await addQuestion(formId, '새 질문');
    await status(formId, { action: 'RESUME' }).expect(200);
    const form = await call('get', `/forms/${formId}/respond`).expect(200);
    const answers = form.body.data.questions.map((q: { id: number }) => ({
      questionId: q.id,
      value: '새 답',
    }));
    expect(answers).toHaveLength(2);
    const edited = await call('put', `/forms/${formId}/responses/me`)
      .send({ answers })
      .expect(200);
    expect(edited.body.data).toMatchObject({
      version: 2,
      answers,
      history: [{ version: 1, answers: body.answers }],
    });
  });
});
