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
import { CanceledResponse } from './../src/responses/canceled-response.entity.js';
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

  const call = (
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));

  /** 게시하고 한 건 신청한다 */
  const apply = async (
    anonymity?: 'CREATOR_ANONYMOUS',
    allowEdit?: boolean,
    waitlisted?: boolean,
  ) => {
    const formId: number = (
      await call('post', '/forms')
        .send({ title: '신청 폼', kind: 'APPLICATION' })
        .expect(201)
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
    if (anonymity || allowEdit) {
      const detail = await call('get', `/forms/${formId}`).expect(200);
      await call('patch', `/forms/${formId}/settings`)
        .set('If-Match', detail.headers.etag)
        .send({ anonymity, allowEdit })
        .expect(200);
    }
    // 대기자를 만들 선택지
    let choice: { id: number; optionId: string } | undefined;
    if (waitlisted) {
      const question = (
        await call('post', `/forms/${formId}/questions`)
          .send({
            sectionId,
            type: 'SINGLE_CHOICE',
            title: '시간',
            required: false,
            order: 1,
            options: [{ label: '1교시' }, { label: '2교시' }],
          })
          .expect(201)
      ).body.data;
      const detail = await call('get', `/forms/${formId}`).expect(200);
      const saved = detail.body.data.questions.find(
        (q: { id: number }) => q.id === question.id,
      );
      choice = { id: question.id, optionId: saved.options[0].id };
      await call('put', `/forms/${formId}/options/${choice.optionId}/capacity`)
        .send({ capacity: 1, waitlist: true })
        .expect(200);
    }
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PUBLISH' })
      .expect(200);
    const { responseId } = (
      await call('post', `/forms/${formId}/responses`)
        .set('Idempotency-Key', randomUUID())
        .send({
          version: 1,
          answers: [
            { questionId, value: '답' },
            ...(choice
              ? [{ questionId: choice.id, value: choice.optionId }]
              : []),
          ],
        })
        .expect(201)
    ).body.data;
    return {
      formId,
      responseId: responseId as string,
      questionId: questionId as number,
    };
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
  });

  it('결과 알림에는 게시한 제목만 담는다', async () => {
    const { formId, responseId } = await apply();
    const { title } = (await call('get', `/forms/${formId}`).expect(200)).body
      .data;
    // 게시하지 않은 제목은 응답자에게 보이지 않는다
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PAUSE' })
      .expect(200);
    const { headers } = await call('get', `/forms/${formId}`).expect(200);
    await call('patch', `/forms/${formId}`)
      .set('If-Match', headers.etag)
      .send({ title: '몰래 고친 제목' })
      .expect(200);
    await review(formId, responseId, { decision: 'APPROVE' }).expect(200);
    const { body } = await call('get', '/notifications?size=1').expect(200);
    expect(body.data[0].body).toBe(`'${title}' 신청이 승인되었어요.`);
  });

  it('승인한 답이 바뀌면 검토 대기로, 취소한 신청은 CANCELED로 남는다', async () => {
    const { formId, responseId, questionId } = await apply(undefined, true);
    const edit = (value: string) =>
      call('put', `/forms/${formId}/responses/me`)
        .send({ answers: [{ questionId, value }] })
        .expect(200);
    const statuses = async () =>
      (await list(formId).expect(200)).body.data.map(
        (a: { status: string }) => a.status,
      );
    await review(formId, responseId, { decision: 'APPROVE' }).expect(200);
    await edit('답');
    expect(await statuses()).toEqual(['APPROVED']);
    await edit('바꾼 답');
    expect(await statuses()).toEqual(['PENDING_REVIEW']);

    await review(formId, responseId, {
      decision: 'REJECT',
      reason: '보완 필요',
    }).expect(200);
    const inbox = await call('get', '/notifications?size=2').expect(200);
    expect(inbox.body.data).toMatchObject([
      { type: 'APPLICATION_REJECTED', link: `/forms/${formId}/submission` },
      { type: 'APPLICATION_APPROVED', link: `/forms/${formId}/submission` },
    ]);
    await edit('또 바꾼 답');
    expect(await statuses()).toEqual(['REJECTED']);
    await call('delete', `/forms/${formId}/responses/me`).expect(204);
    await call('post', `/forms/${formId}/responses`)
      .set('Idempotency-Key', randomUUID())
      .send({ version: 1, answers: [{ questionId, value: '다시' }] })
      .expect(201);

    expect(await statuses()).toEqual(['CANCELED', 'PENDING_REVIEW']);
    const only = await list(formId, '?status=CANCELED&size=1').expect(200);
    expect(only.body.meta.totalCount).toBe(1);
    expect(only.body.data[0]).toMatchObject({
      responseId,
      respondent: { studentNumber: 1103 },
    });
    const canceled = await review(formId, responseId, {
      decision: 'APPROVE',
    }).expect(409);
    expect(canceled.body.error.code).toBe('ALREADY_CANCELED');
    const kept = await db
      .getRepository(CanceledResponse)
      .findOneByOrFail({ id: responseId });
    expect(kept.review).toMatchObject({
      status: 'REJECTED',
      reason: '보완 필요',
    });
  });

  it('정원 대기자는 WAITLISTED로 조회되고 자리가 나야 승인된다', async () => {
    const { formId, responseId } = await apply(undefined, false, true);
    // 학생이 한 명뿐이라 정원을 0으로 내려 대기자로 만든다 (API는 1부터 받는다)
    await db.query(
      'UPDATE option_capacities SET capacity = 0 WHERE formId = ?',
      [formId],
    );
    const res = await list(formId, '?status=WAITLISTED').expect(200);
    expect(res.body.data).toMatchObject([{ responseId, status: 'WAITLISTED' }]);
    const pending = await list(formId, '?status=PENDING_REVIEW').expect(200);
    expect(pending.body.data).toEqual([]);
    // 승인 알림이 가도 자리는 대기로 남으므로 막는다
    const full = await review(formId, responseId, {
      decision: 'APPROVE',
    }).expect(409);
    expect(full.body.error.code).toBe('NO_CAPACITY');
    const reject = { decision: 'REJECT', reason: '정원 초과' };
    await review(formId, responseId, reject).expect(200);
    await review(formId, responseId, { decision: 'APPROVE' }).expect(409);
    await db.query(
      'UPDATE option_capacities SET capacity = 1 WHERE formId = ?',
      [formId],
    );
    await review(formId, responseId, { decision: 'APPROVE' }).expect(200);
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
