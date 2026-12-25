import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { PublishingService } from './../src/publishing/publishing.service.js';
import { RosterStudent } from './../src/roster/roster-student.entity.js';
import { RosterSync } from './../src/roster/roster-sync.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const DATAGSM_ID = '987654341';

describe('Publishing (e2e)', () => {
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
      email: 'publishing-e2e@gsm.hs.kr',
      status: 'ACTIVE' as const,
      objectType: 'STUDENT' as const,
      name: '테스트',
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
        name: `학생${grade}`,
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

  const call = (method: 'get' | 'post' | 'patch' | 'put', path: string) =>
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

  it('질문이 없으면 게시할 수 없다', async () => {
    const id = await createForm();
    const res = await status(id, { action: 'PUBLISH' }).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('게시는 버전을 남기고, 일시정지 후 고쳐 재개하면 새 버전이 된다', async () => {
    const id = await createForm();
    await addQuestion(id, '첫 질문');
    await call('get', `/forms/${id}/share`).expect(409);

    const published = await status(id, { action: 'PUBLISH' }).expect(200);
    expect(published.body.data).toEqual({ status: 'PUBLISHED', version: 1 });
    // 제목도 게시 버전에 들어가므로 게시 중에는 고칠 수 없다
    const live = await call('get', `/forms/${id}`).expect(200);
    const renamed = await call('patch', `/forms/${id}`)
      .set('If-Match', live.headers.etag)
      .send({ title: '바꿈' })
      .expect(409);
    expect(renamed.body.error.code).toBe('PUBLISHED_IMMUTABLE');
    // 이미 열린 폼은 시작 시각을 바꿀 수 없다
    await call('patch', `/forms/${id}/settings`)
      .set('If-Match', live.headers.etag)
      .send({ openAt: new Date(Date.now() + 3_600_000).toISOString() })
      .expect(400);
    await call('post', `/forms/${id}/sections`)
      .send({ title: 'x', order: 0 })
      .expect(409);
    const share = await call('get', `/forms/${id}/share`).expect(200);
    expect(share.body.data.url).toContain(`/forms/${id}/respond`);
    expect(share.body.data.qrCodeUrl).toMatch(/^data:image\/png;base64,/);

    // 내용이 같으면 새 버전을 만들지 않는다
    await status(id, { action: 'PAUSE' }).expect(200);
    const same = await status(id, { action: 'RESUME' }).expect(200);
    expect(same.body.data.version).toBe(1);

    await status(id, { action: 'PAUSE' }).expect(200);
    await addQuestion(id, '둘째 질문');
    const resumed = await status(id, { action: 'RESUME' }).expect(200);
    expect(resumed.body.data.version).toBe(2);

    const list = await call('get', `/forms/${id}/versions`).expect(200);
    expect(list.body.data.map((v: { version: number }) => v.version)).toEqual([
      2, 1,
    ]);
    expect(list.body.data[0].publishedBy.name).toBe('테스트');
    const first = await call('get', `/forms/${id}/versions/1`).expect(200);
    expect(first.body.data.questions).toHaveLength(1);
    await call('get', `/forms/${id}/versions/3`).expect(404);
  });

  it('설정은 If-Match로 고치고, 예약 게시와 마감은 시간이 지나면 반영된다', async () => {
    const id = await createForm();
    await addQuestion(id, '질문');
    const openAt = new Date(Date.now() + 3_600_000).toISOString();
    const closeAt = new Date(Date.now() + 7_200_000).toISOString();
    const detail = await call('get', `/forms/${id}`).expect(200);
    const patch = (body: object) =>
      call('patch', `/forms/${id}/settings`).send(body);

    await patch({ closeAt }).expect(428);
    const ok = await patch({ closeAt, anonymity: 'UNLINKED' })
      .set('If-Match', detail.headers.etag)
      .expect(200);
    expect(ok.body.data).toMatchObject({ closeAt, anonymity: 'UNLINKED' });
    await patch({ openAt: closeAt })
      .set('If-Match', ok.headers.etag)
      .expect(400);

    await status(id, { action: 'SCHEDULE', publishAt: openAt }).expect(200);
    // 열리기 전에 일시정지했다가 재개하면 다시 예약 상태가 된다
    await status(id, { action: 'PAUSE' }).expect(200);
    const waiting = await status(id, { action: 'RESUME' }).expect(200);
    expect(waiting.body.data.status).toBe('SCHEDULED');
    const job = app.get(PublishingService);
    const statusNow = async () =>
      (await call('get', `/forms/${id}`).expect(200)).body.data.status;
    await job.applySchedule(new Date(Date.parse(openAt) + 1));
    expect(await statusNow()).toBe('PUBLISHED');
    await job.applySchedule(new Date(Date.parse(closeAt) + 1));
    expect(await statusNow()).toBe('CLOSED');

    const current = await call('get', `/forms/${id}`).expect(200);
    const locked = await patch({ anonymity: 'NAMED' })
      .set('If-Match', current.headers.etag)
      .expect(409);
    expect(locked.body.error.code).toBe('ANONYMITY_LOCKED');
  });

  it('편집자는 게시한 폼의 시작·마감 시각을 미루기만 할 수 있다', async () => {
    const id = await createForm();
    await addQuestion(id, '질문');
    const role = (value: 'OWNER' | 'EDITOR') =>
      db.getRepository(FormMember).update({ formId: id }, { role: value });
    const at = (hours: number) =>
      new Date(Date.now() + hours * 3_600_000).toISOString();
    const patch = async (body: object, expected: number) => {
      const { headers } = await call('get', `/forms/${id}`).expect(200);
      await call('patch', `/forms/${id}/settings`)
        .set('If-Match', headers.etag)
        .send(body)
        .expect(expected);
    };
    // 초안에서는 자유롭게 정한다
    await role('EDITOR');
    await patch({ closeAt: at(9) }, 200);
    await patch({ closeAt: at(8) }, 200);
    await role('OWNER');
    const openAt = at(2);
    await status(id, { action: 'SCHEDULE', publishAt: openAt }).expect(200);

    await role('EDITOR');
    await patch({ openAt: at(-1) }, 403);
    await patch({ openAt: at(1) }, 403);
    await patch({ closeAt: at(5) }, 403);
    await patch({ openAt, visibility: 'LISTED' }, 200);
    await patch({ openAt: at(3), closeAt: at(10) }, 200);
    await patch({ closeAt: null }, 200);
    await patch({ closeAt: at(20) }, 403);
    await role('OWNER');
    await patch({ openAt: at(1), closeAt: at(5) }, 200);
  });

  it('마감 시각이 지난 폼은 예약 작업 전에 마감을 미뤄도 다시 열리지 않는다', async () => {
    const id = await createForm();
    await addQuestion(id, '질문');
    await status(id, { action: 'PUBLISH' }).expect(200);
    await app
      .get(DataSource)
      .getRepository(Form)
      .update(id, { closeAt: new Date(Date.now() - 1000) });
    const detail = await call('get', `/forms/${id}`).expect(200);
    await call('patch', `/forms/${id}/settings`)
      .send({ closeAt: new Date(Date.now() + 3_600_000).toISOString() })
      .set('If-Match', detail.headers.etag)
      .expect(200);
    const after = await call('get', `/forms/${id}`).expect(200);
    expect(after.body.data.status).toBe('CLOSED');
  });

  it('대상을 저장하고 바꿀 때의 영향을 미리 본다', async () => {
    const id = await createForm();
    const [first, second] = studentIds;
    const saved = await call('put', `/forms/${id}/audience`)
      .send({ type: 'CUSTOM', studentIds: [first] })
      .expect(200);
    expect(saved.body.data.targetCount).toBe(1);

    const preview = await call(
      'get',
      `/forms/${id}/audience/preview?type=CUSTOM&studentIds=${second}`,
    ).expect(200);
    expect(preview.body.data).toMatchObject({
      before: 1,
      after: 1,
      added: 1,
      removed: 1,
    });
    await call('put', `/forms/${id}/audience`)
      .send({ type: 'CUSTOM', studentIds: [4294967295] })
      .expect(400);
    // 학년·반 조건
    await call('put', `/forms/${id}/audience`)
      .send({ type: 'CLASS', classes: [{ grade: 1, classNum: 1 }] })
      .expect(200);
    await call('put', `/forms/${id}/audience`)
      .send({ type: 'GRADE', grades: [1, 2] })
      .expect(200);
  });

  it('저장한 대상을 다시 읽는다', async () => {
    const id = await createForm();
    const read = async () =>
      (await call('get', `/forms/${id}/audience`).expect(200)).body.data;
    expect(await read()).toMatchObject({
      type: 'ALL',
      targetCount: null,
      snapshotAt: null,
    });

    const saved = await call('put', `/forms/${id}/audience`)
      .send({ type: 'CUSTOM', studentIds: [studentIds[0]] })
      .expect(200);
    expect(await read()).toEqual({
      type: 'CUSTOM',
      grades: null,
      classes: null,
      studentIds: [studentIds[0]],
      ...saved.body.data,
      students: [{ id: studentIds[0], name: '학생1', studentNumber: 1101 }],
    });

    await call('put', `/forms/${id}/audience`)
      .send({ type: 'GRADE', grades: [2] })
      .expect(200);
    const grade = await read();
    expect(grade).toMatchObject({ type: 'GRADE', grades: [2] });
    expect(grade).not.toHaveProperty('students');

    // 조회자는 403, 멤버가 아니면 404
    const [{ userId }] = await db
      .getRepository(FormMember)
      .findBy({ formId: id });
    await db
      .getRepository(FormMember)
      .update({ formId: id, userId }, { role: 'VIEWER' });
    await call('get', `/forms/${id}/audience`).expect(403);
    await db.getRepository(FormMember).delete({ formId: id, userId });
    await call('get', `/forms/${id}/audience`).expect(404);
  });
});
