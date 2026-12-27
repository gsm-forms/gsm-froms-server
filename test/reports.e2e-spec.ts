import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

// vitest.config.e2e.ts의 OPERATOR_EMAILS
const OPERATOR = 'reports-operator@gsm.hs.kr';
const DATAGSM_IDS = ['987654351', '987654352', '987654353'];

describe('Reports (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  const formIds: number[] = [];
  let owner: string;
  let reporter: string;
  let operator: string;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    db = app.get(DataSource);
    await db.getRepository(User).delete({ datagsmId: In(DATAGSM_IDS) });
    [owner, reporter, operator] = await Promise.all(
      DATAGSM_IDS.map(async (datagsmId, i) => {
        const { id } = await db.getRepository(User).save({
          datagsmId,
          email: i === 2 ? OPERATOR : `reports-${i}@gsm.hs.kr`,
          status: 'ACTIVE' as const,
          objectType: 'STUDENT' as const,
          name: '테스트',
          syncedAt: new Date(),
        });
        const sid = randomBytes(32).toString('base64url');
        await db.getRepository(Session).insert({
          tokenHash: createHash('sha256').update(sid).digest('base64url'),
          userId: id,
          expiresAt: new Date(Date.now() + 60_000),
        });
        return sid;
      }),
    );
  });

  afterAll(async () => {
    if (formIds.length) await db.getRepository(Form).delete(formIds);
    await db.getRepository(User).delete({ datagsmId: In(DATAGSM_IDS) });
    await app.close();
  });

  const call = (
    sid: string,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));

  it('신고한 폼을 운영자가 정지하면 기각 전까지 다시 열 수 없다', async () => {
    const formId: number = (
      await call(owner, 'post', '/forms').send({ title: '사칭 폼' }).expect(201)
    ).body.data.id;
    formIds.push(formId);
    const report = (body: object) =>
      call(reporter, 'post', `/forms/${formId}/reports`).send(body);
    const status = (action: string) =>
      call(owner, 'patch', `/forms/${formId}/status`).send({ action });

    // 초안은 신고할 수 없다
    await report({ reason: 'ABUSE' }).expect(404);
    const { id: sectionId } = (
      await call(owner, 'post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    await call(owner, 'post', `/forms/${formId}/questions`)
      .send({ sectionId, type: 'SHORT_TEXT', title: '비밀번호', order: 0 })
      .expect(201);
    await status('PUBLISH').expect(200);

    await report({ reason: 'SPAM' }).expect(400);
    const { reportId } = (await report({ reason: 'ABUSE' }).expect(201)).body
      .data;
    // 처리 전에 다시 신고하면 같은 신고를 고친다
    const again = await report({ reason: 'IMPERSONATION', detail: '사칭' });
    expect(again.body.data.reportId).toBe(reportId);

    await call(reporter, 'get', '/admin/reports').expect(403);
    const list = await call(
      operator,
      'get',
      '/admin/reports?status=PENDING&size=100',
    ).expect(200);
    const row = list.body.data.find(
      (r: { reportId: number }) => r.reportId === reportId,
    );
    expect(row).toMatchObject({
      formId,
      formTitle: '사칭 폼',
      reason: 'IMPERSONATION',
      detail: '사칭',
    });
    expect(row).not.toHaveProperty('reporterId');

    const all = await call(operator, 'get', '/admin/reports').expect(200);
    expect(all.body.data[0].reportId).toBe(reportId);

    const handle = (action: string, id = reportId) =>
      call(operator, 'patch', `/admin/reports/${id}`).send({ action });
    await handle('SUSPEND_FORM', 4294967295).expect(404);
    await handle('SUSPEND_FORM').expect(200);
    await handle('SUSPEND_FORM').expect(409);
    const form = await db.getRepository(Form).findOneByOrFail({ id: formId });
    expect(form.status).toBe('PAUSED');
    const blocked = await status('RESUME').expect(409);
    expect(blocked.body.error.code).toBe('FORM_SUSPENDED');

    // 게시한 뒤 고치고 있는 제목은 신고 목록에 나오지 않는다
    const { headers } = await call(owner, 'get', `/forms/${formId}`).expect(200);
    await call(owner, 'patch', `/forms/${formId}`)
      .set('If-Match', headers.etag)
      .send({ title: '고친 제목' })
      .expect(200);
    const edited = await call(operator, 'get', '/admin/reports?size=100').expect(
      200,
    );
    expect(edited.body.data).toContainEqual(
      expect.objectContaining({ reportId, formTitle: '사칭 폼' }),
    );

    const remove = () => call(owner, 'delete', `/forms/${formId}`);
    const kept = await remove().expect(409);
    expect(kept.body.error.code).toBe('HAS_REPORTS');

    await handle('DISMISS').expect(200);
    await status('RESUME').expect(200);
    await handle('DISMISS').expect(409);
    // 처리된 뒤의 신고는 새로 접수된다
    const next = await report({ reason: 'ABUSE' }).expect(201);
    expect(next.body.data.reportId).not.toBe(reportId);
    // 대기·정지 신고가 있으면 삭제할 수 없고, 모두 기각되면 할 수 있다
    await remove().expect(409);
    await handle('DISMISS', next.body.data.reportId).expect(200);
    await remove().expect(204);
  });
});
