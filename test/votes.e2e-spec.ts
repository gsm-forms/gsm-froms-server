import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { FormResponse } from './../src/responses/form-response.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

// 0번은 폼 작성자, 1번은 학생
const IDS = ['987657000', '987657001'];

describe('Votes (e2e)', () => {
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
        email: `votes-e2e-${i}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        name: `투표학생${i}`,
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

  const create = async (type = 'SINGLE_CHOICE', voteMode = true) => {
    const formId: number = (
      await call('post', '/forms').send({ title: '투표' }).expect(201)
    ).body.data.id;
    formIds.push(formId);
    const { id: sectionId } = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data;
    await call('post', `/forms/${formId}/questions`)
      .send({
        sectionId,
        type,
        title: '후보',
        order: 0,
        ...(type.endsWith('CHOICE') && {
          options: [{ label: 'A' }, { label: 'B' }],
        }),
      })
      .expect(201);
    const settings = async (body: object) => {
      const { headers } = await call('get', `/forms/${formId}`).expect(200);
      return call('patch', `/forms/${formId}/settings`)
        .set('If-Match', headers.etag)
        .send(body);
    };
    if (voteMode) expect((await settings({ voteMode })).status).toBe(200);
    const status = (action: string) =>
      call('patch', `/forms/${formId}/status`).send({ action });
    return { formId, settings, status };
  };

  const publish = async (type?: string, voteMode?: boolean) => {
    const form = await create(type, voteMode);
    const { formId } = form;
    await form.status('PUBLISH').expect(200);
    const { body } = await call('get', `/forms/${formId}/respond`).expect(200);
    const [a, b]: string[] = (body.data.questions[0].options ?? []).map(
      (o: { id: string }) => o.id,
    );
    const vote = (optionIds: string[], i = 1) =>
      call('post', `/forms/${formId}/votes`, i).send({ optionIds });
    const result = (i = 1) => call('get', `/forms/${formId}/votes/result`, i);
    return { ...form, a, b, vote, result };
  };

  it('1인 1회이고 바꿀 수 없으며, 결과는 마감 뒤에 연다', async () => {
    const { formId, a, b, status, vote, result } = await publish();
    await vote(['없음']).expect(400);
    await vote([a, b]).expect(400);
    await vote([]).expect(400);
    await vote([a]).expect(201);
    const again = await vote([b]).expect(409);
    expect(again.body.error.code).toBe('VOTE_LIMIT_EXCEEDED');
    await call('delete', `/forms/${formId}/responses/me`, 1).expect(403);
    await call('post', `/forms/${formId}/responses`, 1)
      .set('Idempotency-Key', randomUUID())
      .send({ version: 1, answers: [] })
      .expect(409);
    // 누가 무엇을 골랐는지 남기지 않는다
    const saved = await db.getRepository(FormResponse).findBy({ formId });
    expect(saved.map((r) => r.respondentId)).toEqual([null]);

    const open = await result(0).expect(403);
    expect(open.body.error.code).toBe('RESULT_NOT_PUBLIC');
    await status('CLOSE').expect(200);
    await vote([a], 0).expect(410);
    for (const i of [0, 1]) {
      const { body } = await result(i).expect(200);
      expect(body.data).toEqual([
        { optionId: a, count: 1 },
        { optionId: b, count: 0 },
      ]);
    }
  });

  it('복수 선택은 고른 수만큼 세고, 동시에 보내도 한 번만 받는다', async () => {
    const { a, b, status, vote, result } = await publish('MULTI_CHOICE');
    const sent = await Promise.all(
      Array.from({ length: 10 }, () => vote([a, b])),
    );
    expect(sent.map((r) => r.status).sort((x, y) => x - y)).toEqual([
      201,
      ...Array<number>(9).fill(409),
    ]);
    await status('CLOSE').expect(200);
    const { body } = await result().expect(200);
    expect(body.data).toEqual([
      { optionId: a, count: 1 },
      { optionId: b, count: 1 },
    ]);
  });

  it('투표 폼은 일반 응답으로 받지 않아 취소·수정으로 우회할 수 없다', async () => {
    const { formId, a, settings, vote } = await publish();
    const submit = await call('post', `/forms/${formId}/responses`, 1)
      .set('Idempotency-Key', randomUUID())
      .send({ version: 1, answers: [] })
      .expect(409);
    expect(submit.body.error.code).toBe('VOTE_FORM');
    await call('put', `/forms/${formId}/respond/draft`, 1)
      .send({ answers: [], baseDraftVersion: 0 })
      .expect(409);
    // 게시한 뒤에는 모드를 끌 수 없다
    const off = await settings({ voteMode: false });
    expect(off.status).toBe(409);
    expect(off.body.error.code).toBe('VOTE_MODE_LOCKED');
    await vote([a]).expect(201);

    const copy = await call('post', `/forms/${formId}/duplicate`)
      .send({})
      .expect(201);
    formIds.push(copy.body.data.id);
    const detail = await call('get', `/forms/${copy.body.data.id}`).expect(200);
    expect(detail.body.data.settings.voteMode).toBe(true);
  });

  it('일반 폼에는 투표할 수 없고, 게시한 뒤에 투표 폼으로 바꿀 수도 없다', async () => {
    const { a, settings, status, vote, result } = await publish(
      'SINGLE_CHOICE',
      false,
    );
    const res = await vote([a]).expect(409);
    expect(res.body.error.code).toBe('NOT_VOTE_FORM');
    expect((await settings({ voteMode: true })).status).toBe(409);
    await status('CLOSE').expect(200);
    await result().expect(409);
  });

  it('작성자도 진행 중 표 수와 개별 표를 볼 수 없고, 마감하면 집계만 본다', async () => {
    const { formId, a, b, settings, status, vote } = await publish();
    const statistics = async () =>
      (await call('get', `/forms/${formId}/statistics`).expect(200)).body.data;
    await vote([a]).expect(201);
    await vote([b], 0).expect(201);
    expect(await statistics()).toMatchObject({
      totalResponses: 2,
      questions: [{ answeredCount: null, distribution: null, hidden: true }],
    });

    const [{ id: responseId }] = await db
      .getRepository(FormResponse)
      .findBy({ formId });
    const secret = async () => {
      for (const path of [
        'responses',
        'responses?status=CANCELED',
        `responses/${responseId}`,
        'applications',
      ]) {
        const res = await call('get', `/forms/${formId}/${path}`).expect(403);
        expect(res.body.error.code).toBe('VOTE_FORM');
      }
      const res = await call('post', `/forms/${formId}/exports`)
        .send({ format: 'CSV' })
        .expect(403);
      expect(res.body.error.code).toBe('EXPORT_NOT_ALLOWED');
    };
    await secret();
    // 일시정지는 다시 열 수 있어 마감으로 보지 않는다
    await status('PAUSE').expect(200);
    expect((await statistics()).questions[0].answeredCount).toBeNull();
    expect((await settings({ visibility: 'LISTED' })).status).toBe(200);

    await status('CLOSE').expect(200);
    await secret();
    expect((await statistics()).questions[0].answeredCount).toBe(2);
  });

  it('투표 폼에는 정원을 둘 수 없고, 정원이 있으면 투표 폼으로 바꿀 수 없다', async () => {
    const capacity = async (formId: number) => {
      const { body } = await call('get', `/forms/${formId}`).expect(200);
      const optionId = body.data.questions[0].options[0].id;
      return call('put', `/forms/${formId}/options/${optionId}/capacity`).send({
        capacity: 1,
      });
    };
    const denied = await capacity((await create()).formId);
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('VOTE_FORM');

    const plain = await create('SINGLE_CHOICE', false);
    expect((await capacity(plain.formId)).status).toBe(200);
    const locked = await plain.settings({ voteMode: true });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe('VOTE_MODE_LOCKED');
  });

  it('선택형 질문 하나가 아니면 투표 폼으로 게시할 수 없다', async () => {
    const { status } = await create('SHORT_TEXT');
    await status('PUBLISH').expect(400);
  });
});
