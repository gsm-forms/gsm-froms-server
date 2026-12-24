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
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const DATAGSM_ID = '987654371';

describe('Applications (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let sid: string;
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
      email: 'applications-e2e@gsm.hs.kr',
      status: 'ACTIVE' as const,
      objectType: 'STUDENT' as const,
      name: '신청학생',
      studentRole: 'GENERAL_STUDENT' as const,
      studentNumber: 1103,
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
  });

  afterAll(async () => {
    if (formIds.length) await db.getRepository(Form).delete(formIds);
    await db.getRepository(User).delete({ datagsmId: DATAGSM_ID });
    await app.close();
  });

  const call = (method: 'get' | 'post' | 'patch', path: string) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));

  /** 게시하고 한 건 신청한다 */
  const apply = async (anonymity?: 'CREATOR_ANONYMOUS') => {
    const formId: number = (
      await call('post', '/forms').send({ title: '신청 폼' }).expect(201)
    ).body.data.id;
    formIds.push(formId);
    const { id: sectionId } = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    const { id: questionId } = (
      await call('post', `/forms/${formId}/questions`)
        .send({ sectionId, type: 'SHORT_TEXT', title: '동기', order: 0 })
        .expect(201)
    ).body.data;
    if (anonymity) {
      const detail = await call('get', `/forms/${formId}`).expect(200);
      await call('patch', `/forms/${formId}/settings`)
        .set('If-Match', detail.headers.etag)
        .send({ anonymity })
        .expect(200);
    }
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PUBLISH' })
      .expect(200);
    const { responseId } = (
      await call('post', `/forms/${formId}/responses`)
        .set('Idempotency-Key', randomUUID())
        .send({ version: 1, answers: [{ questionId, value: '답' }] })
        .expect(201)
    ).body.data;
    return { formId, responseId: responseId as string };
  };

  const list = (formId: number, query = '') =>
    call('get', `/forms/${formId}/applications${query}`);
  const review = (formId: number, responseId: string, body: object) =>
    call('post', `/forms/${formId}/applications/${responseId}/review`).send(
      body,
    );

  it('신청을 승인·반려하고 상태로 거른다', async () => {
    const { formId, responseId } = await apply();
    const pending = await list(formId, '?status=PENDING_REVIEW').expect(200);
    expect(pending.body.meta.totalCount).toBe(1);
    expect(pending.body.data[0]).toMatchObject({
      responseId,
      respondent: { name: '신청학생', studentNumber: 1103 },
      status: 'PENDING_REVIEW',
    });

    const noReason = await review(formId, responseId, {
      decision: 'REJECT',
      reason: '  ',
    }).expect(400);
    expect(noReason.body.error.code).toBe('REASON_REQUIRED');

    const nullReason = await review(formId, responseId, {
      decision: 'REJECT',
      reason: null,
    }).expect(400);
    expect(nullReason.body.error.code).toBe('REASON_REQUIRED');

    const approved = await review(formId, responseId, {
      decision: 'APPROVE',
    }).expect(200);
    expect(approved.body.data).toEqual({ status: 'APPROVED' });
    await review(formId, responseId, {
      decision: 'REJECT',
      reason: '정원 초과',
    }).expect(200);

    const rejected = await list(formId, '?status=REJECTED').expect(200);
    expect(rejected.body.data).toMatchObject([
      { responseId, status: 'REJECTED' },
    ]);
    const none = await list(formId, '?status=PENDING_REVIEW').expect(200);
    expect(none.body.data).toEqual([]);

    await db.query(
      "UPDATE application_reviews SET status = 'CANCELED' WHERE responseId = ?",
      [responseId],
    );
    const canceled = await review(formId, responseId, {
      decision: 'APPROVE',
    }).expect(409);
    expect(canceled.body.error.code).toBe('ALREADY_CANCELED');
  });

  it('익명 폼은 신청자를 내지 않고, 다른 폼의 응답과 권한 없는 역할은 막는다', async () => {
    const { formId, responseId } = await apply('CREATOR_ANONYMOUS');
    const res = await list(formId).expect(200);
    expect(res.body.data[0]).not.toHaveProperty('respondent');
    const other = await apply();
    await review(formId, other.responseId, { decision: 'APPROVE' }).expect(404);
    await db.getRepository(FormMember).update({ formId }, { role: 'EDITOR' });
    await list(formId).expect(403);
    await review(formId, responseId, { decision: 'APPROVE' }).expect(403);
  });
});
