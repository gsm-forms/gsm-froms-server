import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, IsNull } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { DiscordLink } from './../src/discord/discord-link.entity.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import {
  FormMember,
  type FormRole,
} from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { FormReport } from './../src/reports/form-report.entity.js';
import { RosterStudent } from './../src/roster/roster-student.entity.js';
import { FormResponse } from './../src/responses/form-response.entity.js';
import { ResultExport } from './../src/results/result-export.entity.js';
import { ExportsService } from './../src/results/exports.service.js';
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
    const one = await results(formId, `responses/${responseId}`).expect(200);
    expect(one.body.data).toMatchObject({
      status: 'SUBMITTED',
      questions: [{ id: body.answers[0].questionId }],
      history: [],
    });
    for (const [query, count] of [
      ['grade=1&classNum=1', 1],
      ['grade=2', 0],
      ['status=SUBMITTED', 1],
      ['status=EDITED', 0],
      ['status=CANCELED', 0],
    ] as const) {
      const filtered = await results(formId, `responses?${query}`).expect(200);
      expect(filtered.body.meta.totalCount).toBe(count);
    }
    await results(formId, `responses/${'0'.repeat(64)}`).expect(404);

    const stats = await results(formId, 'statistics').expect(200);
    expect(stats.body.data).toMatchObject({
      totalResponses: 1,
      todayResponses: 1,
      questions: [{ answeredCount: 1, hidden: true }],
    });
    const state = await results(formId, 'submission-status').expect(200);
    expect(state.body.data).toMatchObject({
      targetCount: 2,
      submittedCount: 1,
      notSubmittedCount: 1,
      discordLinkedCount: 1,
      notLinkedCount: 1,
      classes: [
        { grade: 1, classNum: 1, targetCount: 1, submittedCount: 1 },
        { grade: 2, classNum: 1, targetCount: 1, submittedCount: 0 },
      ],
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

  it('수정 이력과 취소한 응답을 보여준다', async () => {
    const { formId, body } = await publish({ allowEdit: true });
    const { responseId } = (
      await submit(formId, randomUUID(), body).expect(201)
    ).body.data;
    const { questionId } = body.answers[0];
    await call('put', `/forms/${formId}/responses/me`)
      .send({ answers: [{ questionId, value: '고친 답' }] })
      .expect(200);
    const edited = await results(formId, `responses/${responseId}`).expect(200);
    expect(edited.body.data).toMatchObject({
      status: 'EDITED',
      history: [{ changedQuestionIds: [questionId] }],
    });

    await call('delete', `/forms/${formId}/responses/me`).expect(204);
    const live = await results(formId, 'responses').expect(200);
    expect(live.body.data).toEqual([]);
    const canceled = await results(
      formId,
      'responses?status=CANCELED&grade=1&keyword=결과학생',
    ).expect(200);
    expect(canceled.body.data).toMatchObject([
      { responseId, status: 'CANCELED', answers: [] },
    ]);
    await results(formId, `responses/${responseId}`).expect(200);
  });

  it('익명 폼은 응답자와 미제출자를 내지 않는다', async () => {
    const { formId, body } = await publish({
      anonymity: 'CREATOR_ANONYMOUS',
    });
    await submit(formId, randomUUID(), body).expect(201);
    const list = await results(formId, 'responses').expect(200);
    expect(list.body.data[0]).not.toHaveProperty('respondent');
    await results(formId, 'responses?grade=1').expect(403);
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
    expect(state.body.data.classes).toEqual([
      { grade: 2, classNum: 1, targetCount: 1, submittedCount: null },
    ]);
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

  const role = (formId: number, value: FormRole) =>
    db.getRepository(FormMember).update({ formId }, { role: value });
  const currentEtag = async (formId: number) =>
    (await call('get', `/forms/${formId}`).expect(200)).headers.etag;
  const setVisibility = async (formId: number, value: object) =>
    call('patch', `/forms/${formId}/result-visibility`)
      .set('If-Match', await currentEtag(formId))
      .send(value);

  it('결과는 마감 뒤에 설정에 따라 공개한다', async () => {
    const { formId, body } = await publish();
    await submit(formId, randomUUID(), body).expect(201);
    const guest = () =>
      request(app.getHttpServer()).get(
        `/api/v1/forms/${formId}/results/public`,
      );
    const member = () => call('get', `/forms/${formId}/results/public`);

    const hidden = await guest().expect(403);
    expect(hidden.body.error.code).toBe('RESULT_NOT_PUBLIC');
    // 비공개면 제목도 알려주지 않는다
    expect(hidden.body.error.details).toBeUndefined();
    expect((await setVisibility(formId, { visibility: 'PUBLIC' })).status).toBe(
      200,
    );
    const early = await guest().expect(403); // 응답을 받는 중
    expect(early.body.error.details).toEqual({
      title: '게시 폼',
      publicAt: null,
    });
    await status(formId, { action: 'CLOSE' }).expect(200);
    // 게시하지 않은 제목은 나가지 않는다
    await db.getRepository(Form).update(formId, { title: '고치는 중' });
    const res = await guest().expect(200);
    expect(res.body.data).toMatchObject({
      title: '게시 폼',
      totalResponses: 1,
      questions: [{ distribution: null, hidden: true }],
    });

    await setVisibility(formId, { visibility: 'AFTER_CLOSE' });
    await guest().expect(403);
    await member().expect(200);
    await call('put', `/forms/${formId}/audience`)
      .send({ type: 'CUSTOM', studentIds: [studentIds[1]] })
      .expect(200);
    await member().expect(403); // 응답 대상이 아님
  });

  it('신고로 정지한 폼은 기각 전까지 결과를 공개하지 않는다', async () => {
    const { formId } = await publish();
    await setVisibility(formId, { visibility: 'PUBLIC' });
    await status(formId, { action: 'CLOSE' }).expect(200);
    const read = () => call('get', `/forms/${formId}/results/public`);
    const reports = db.getRepository(FormReport);
    const { id } = await reports.save({ formId, reason: 'PRIVACY' as const });
    await read().expect(200); // 처리 전 신고는 막지 않는다
    await reports.update(id, { status: 'SUSPENDED' });
    expect((await read().expect(403)).body.error.code).toBe(
      'RESULT_NOT_PUBLIC',
    );
    await reports.update(id, { status: 'DISMISSED' });
    await read().expect(200);
  });

  it('공개 예약은 생략하면 유지하고 null이나 비공개로 지운다', async () => {
    const { formId } = await publish();
    await status(formId, { action: 'CLOSE' }).expect(200);
    const publishAt = '2099-01-01T00:00:00.000Z';
    const set = async (value: object) =>
      (await setVisibility(formId, value)).body.data;
    expect(await set({ visibility: 'AFTER_CLOSE', publishAt })).toEqual({
      visibility: 'AFTER_CLOSE',
      publishAt,
    });
    expect(await set({ visibility: 'PUBLIC' })).toEqual({
      visibility: 'PUBLIC',
      publishAt,
    });
    const waiting = await call('get', `/forms/${formId}/results/public`).expect(
      403,
    );
    expect(waiting.body.error.details).toMatchObject({ publicAt: publishAt });
    // 마감 전이어도 공개 예약이 더 늦으면 그 시각이다
    const forms = db.getRepository(Form);
    const closeAt = new Date(Date.now() + 3_600_000);
    await forms.update(formId, { status: 'PUBLISHED', closeAt });
    const open = await call('get', `/forms/${formId}/results/public`).expect(
      403,
    );
    expect(open.body.error.details.publicAt).toBe(publishAt);
    await forms.update(formId, { status: 'CLOSED', closeAt: null });
    await set({ visibility: 'PUBLIC', publishAt: null });
    await call('get', `/forms/${formId}/results/public`).expect(200);

    await set({ visibility: 'PUBLIC', publishAt });
    await call('patch', `/forms/${formId}/settings`)
      .set('If-Match', await currentEtag(formId))
      .send({ resultVisibility: 'PRIVATE' })
      .expect(200);
    const form = await db.getRepository(Form).findOneByOrFail({ id: formId });
    expect(form.resultPublishAt).toBeNull();
    const bad = await setVisibility(formId, {
      visibility: 'PRIVATE',
      publishAt,
    });
    expect(bad.status).toBe(400);
  });

  it('결과 공개는 소유자만, 동시에 바꾸면 하나만 된다', async () => {
    const { formId } = await publish();
    const tag = await currentEtag(formId);
    const patch = (path: string, value: object) =>
      call('patch', `/forms/${formId}/${path}`)
        .set('If-Match', tag)
        .send(value);
    await call('patch', `/forms/${formId}/result-visibility`)
      .send({ visibility: 'PUBLIC' })
      .expect(428);

    for (const value of ['EDITOR', 'RESULT_MANAGER', 'VIEWER'] as const) {
      await role(formId, value);
      await patch('result-visibility', { visibility: 'PUBLIC' }).expect(403);
      await patch('settings', { resultVisibility: 'PUBLIC' }).expect(403);
    }
    // 편집자가 값을 바꾸지 않고 함께 보내는 것은 된다
    await role(formId, 'EDITOR');
    const kept = await patch('settings', {
      resultVisibility: 'PRIVATE',
      allowEdit: true,
    }).expect(200);

    await role(formId, 'OWNER');
    const both = await Promise.all(
      ['PUBLIC', 'AFTER_CLOSE'].map((visibility) =>
        call('patch', `/forms/${formId}/result-visibility`)
          .set('If-Match', kept.headers.etag)
          .send({ visibility }),
      ),
    );
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(both.find((r) => r.status === 200)!.headers.etag).toBe(
      await currentEtag(formId),
    );
  });

  it('CSV·XLSX로 내보내고, 만료되면 410', async () => {
    const { formId, body } = await publish();
    body.answers[0].value = '=1+1';
    await submit(formId, randomUUID(), body).expect(201);
    const create = async (format: string) =>
      (
        await call('post', `/forms/${formId}/exports`)
          .send({ format })
          .expect(202)
      ).body.data.exportId as string;

    const exportId = await create('CSV');
    const ready = await call(
      'get',
      `/forms/${formId}/exports/${exportId}`,
    ).expect(200);
    expect(ready.body.data.status).toBe('READY');
    const path = ready.body.data.downloadUrl.replace('/api/v1', '');
    const csv = await call('get', path).expect(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('"결과학생1",1102,"\'=1+1"');

    const xlsxId = await create('XLSX');
    const xlsx = await call(
      'get',
      `/forms/${formId}/exports/${xlsxId}/file`,
    ).expect(200);
    expect(xlsx.headers['content-disposition']).toContain('.xlsx');

    await db
      .getRepository(ResultExport)
      .update(exportId, { expiresAt: new Date(Date.now() - 1000) });
    const expired = await call('get', path).expect(410);
    expect(expired.body.error.code).toBe('EXPORT_EXPIRED');
    await db.getRepository(ResultExport).delete({ formId });
  });

  it('익명 비연결 폼은 내보낼 수 없다', async () => {
    const { formId } = await publish({ anonymity: 'UNLINKED' });
    const res = await call('post', `/forms/${formId}/exports`)
      .send({ format: 'CSV' })
      .expect(403);
    expect(res.body.error.code).toBe('EXPORT_NOT_ALLOWED');
  });

  const requestExport = (formId: number, value: object = {}) =>
    call('post', `/forms/${formId}/exports`).send({ format: 'CSV', ...value });
  const file = (formId: number, exportId: string) =>
    call('get', `/forms/${formId}/exports/${exportId}/file`);

  it('내보내기는 결과 권한이 있는 요청자 본인만 받는다', async () => {
    const { formId, body } = await publish();
    await submit(formId, randomUUID(), body).expect(201);
    const { exportId } = (await requestExport(formId).expect(202)).body.data;
    const exports = db.getRepository(ResultExport);
    try {
      for (const value of ['EDITOR', 'VIEWER'] as const) {
        await role(formId, value);
        await requestExport(formId).expect(403);
        await call('get', `/forms/${formId}/exports/${exportId}`).expect(403);
        await file(formId, exportId).expect(403);
      }
      await role(formId, 'RESULT_MANAGER');
      const before = await exports.findOneByOrFail({ id: exportId });
      expect(before.downloadedAt).toBeNull();
      await file(formId, exportId).expect(200);
      const after = await exports.findOneByOrFail({ id: exportId });
      expect(after.downloadedAt).toBeInstanceOf(Date);

      await exports.update(exportId, { userId: after.userId + 1 });
      await call('get', `/forms/${formId}/exports/${exportId}`).expect(404);
      await file(formId, exportId).expect(404);
    } finally {
      await exports.delete({ formId });
    }
  });

  it('검색·질문으로 고르고, 폼에 없는 질문은 거절한다', async () => {
    const { formId, body } = await publish();
    await submit(formId, randomUUID(), body).expect(201);
    const { questionId } = body.answers[0];
    try {
      const lines = async (value: object) => {
        const res = await requestExport(formId, value).expect(202);
        const csv = await file(formId, res.body.data.exportId).expect(200);
        return csv.text.trim().split('\r\n').length;
      };
      expect(await lines({ filter: { keyword: '결과학생1' } })).toBe(2);
      expect(await lines({ filter: { keyword: '없음' } })).toBe(1);
      expect(await lines({ columns: [questionId] })).toBe(2);
      await requestExport(formId, { columns: [4294967295] }).expect(400);
      await requestExport(formId, {
        filter: { questionId: 4294967295 },
      }).expect(400);
    } finally {
      await db.getRepository(ResultExport).delete({ formId });
    }
  });

  it('요청한 뒤의 재게시는 파일에 섞이지 않고, 익명으로 바뀌면 막는다', async () => {
    const { formId, body } = await publish();
    await submit(formId, randomUUID(), body).expect(201);
    const { exportId } = (await requestExport(formId).expect(202)).body.data;
    try {
      await status(formId, { action: 'PAUSE' }).expect(200);
      await addQuestion(formId, '나중 질문');
      await status(formId, { action: 'RESUME' }).expect(200);
      const csv = await file(formId, exportId).expect(200);
      expect(csv.text).not.toContain('나중 질문');

      await call('patch', `/forms/${formId}/settings`)
        .set('If-Match', await currentEtag(formId))
        .send({ anonymity: 'CREATOR_ANONYMOUS' })
        .expect(200);
      const res = await file(formId, exportId).expect(403);
      expect(res.body.error.code).toBe('EXPORT_NOT_ALLOWED');
    } finally {
      await db.getRepository(ResultExport).delete({ formId });
    }
  });

  it('답이 커도 결과 목록과 내보내기가 제출 순서로 나온다', async () => {
    const { formId, body } = await publish();
    // MySQL이 답(JSON)을 함께 정렬하면 sort_buffer를 넘는 크기
    const value = '가'.repeat(400_000);
    const ids = ['c', 'a', 'b'].map((c) => c.repeat(64));
    await db.getRepository(FormResponse).insert(
      ids.map((id, i) => ({
        id,
        formId,
        version: 1,
        respondentId: null,
        answers: [{ ...body.answers[0], value }],
        requestHash: '0'.repeat(64),
        // 뒤의 둘은 같은 시각이라 id 순
        submittedAt: new Date(Date.UTC(2026, 0, Math.min(i, 1) + 1)),
      })),
    );
    const order = async (sort: string) => {
      const res = await results(formId, `responses?sort=${sort}`).expect(200);
      return res.body.data.map((r: { responseId: string }) => r.responseId[0]);
    };
    expect(await order('submittedAt,asc')).toEqual(['c', 'a', 'b']);
    expect(await order('submittedAt,desc')).toEqual(['a', 'b', 'c']);
    const { exportId } = (await requestExport(formId).expect(202)).body.data;
    try {
      await file(formId, exportId).expect(200);
    } finally {
      await db.getRepository(ResultExport).delete({ formId });
    }
  });

  it('요청한 뒤에 다시 게시해 수정·취소해도 요청한 시점의 답을 내려받는다', async () => {
    const { formId, body } = await publish({ allowEdit: true });
    await submit(formId, randomUUID(), body).expect(201);
    const { exportId } = (await requestExport(formId).expect(202)).body.data;
    const answers = [{ ...body.answers[0], value: '고친 답' }];
    try {
      await status(formId, { action: 'PAUSE' }).expect(200);
      await status(formId, { action: 'RESUME' }).expect(200);
      await call('put', `/forms/${formId}/responses/me`)
        .send({ answers })
        .expect(200);
      const edited = await file(formId, exportId).expect(200);
      expect(edited.text).toContain('"답"');
      expect(edited.text).not.toContain('고친 답');

      await call('delete', `/forms/${formId}/responses/me`).expect(204);
      const canceled = await file(formId, exportId).expect(200);
      expect(canceled.text).toBe(edited.text);

      const exports = db.getRepository(ResultExport);
      await exports.update(exportId, { expiresAt: new Date(0) });
      await app.get(ExportsService).clearExpiredSnapshots();
      const cleared = { id: exportId, snapshot: IsNull() };
      expect(await exports.existsBy(cleared)).toBe(true);
      // 저장본이 없으면(이 열이 생기기 전의 요청) 만료 전이어도 410
      await exports.update(exportId, {
        expiresAt: new Date(Date.now() + 60_000),
      });
      await call('get', `/forms/${formId}/exports/${exportId}`).expect(410);
      await file(formId, exportId).expect(410);
    } finally {
      await db.getRepository(ResultExport).delete({ formId });
    }
  });

  it('작성자 익명 폼은 응답 5개부터 이름 없이 내보낸다', async () => {
    const { formId, body } = await publish({ anonymity: 'CREATOR_ANONYMOUS' });
    await submit(formId, randomUUID(), body).expect(201);
    const few = await requestExport(formId).expect(403);
    expect(few.body.error.code).toBe('EXPORT_NOT_ALLOWED');
    await db.getRepository(FormResponse).insert(
      [1, 2, 3, 4].map((n) => ({
        id: randomBytes(32).toString('hex'),
        formId,
        version: 1,
        respondentId: null,
        answers: [{ ...body.answers[0], value: `답${n}` }],
        requestHash: '0'.repeat(64),
        submittedAt: new Date(),
      })),
    );
    // 검색으로 5개 아래로 좁히는 것도 막는다
    await requestExport(formId, { filter: { keyword: '답1' } }).expect(403);
    const { exportId } = (await requestExport(formId).expect(202)).body.data;
    try {
      const csv = await file(formId, exportId).expect(200);
      expect(csv.text).not.toContain('이름');
      expect(csv.text).not.toContain('결과학생1');
    } finally {
      await db.getRepository(ResultExport).delete({ formId });
    }
  });
});
