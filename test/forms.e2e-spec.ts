import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { Form } from './../src/forms/form.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const DATAGSM_IDS = [987654331, 987654332, 987654333];

describe('Forms (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  const sessions: { id: number; sid: string }[] = [];

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    db = app.get(DataSource);
    await db
      .getRepository(User)
      .delete({ datagsmId: In(DATAGSM_IDS.map(String)) });
    for (const datagsmId of DATAGSM_IDS) {
      const sid = randomBytes(32).toString('base64url');
      const { id } = await db.getRepository(User).save({
        datagsmId: String(datagsmId),
        email: `forms-e2e-${datagsmId}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        name: '테스트',
        studentRole: 'GENERAL_STUDENT' as const,
        studentNumber: 1101,
        grade: 1,
        classNum: 1,
        syncedAt: new Date(),
      });
      await db.getRepository(Session).insert({
        tokenHash: createHash('sha256').update(sid).digest('base64url'),
        userId: id,
        expiresAt: new Date(Date.now() + 60_000),
      });
      sessions.push({ id, sid });
    }
  });

  afterAll(async () => {
    // 폼은 form_members를 통해 사용자와 함께 지워지지 않으므로 직접 지운다
    const members = await db
      .getRepository(FormMember)
      .findBy(sessions.map(({ id }) => ({ userId: id })));
    await db.getRepository(Form).delete(members.map((m) => m.formId));
    await db
      .getRepository(User)
      .delete({ datagsmId: In(DATAGSM_IDS.map(String)) });
    await app.close();
  });

  const [owner, other, viewer] = [0, 1, 2];
  const call = (
    as: number,
    method: 'get' | 'post' | 'patch' | 'delete',
    path: string,
  ) => {
    const { sid } = sessions[as];
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));
  };
  const create = async (title = '폼') =>
    (await call(owner, 'post', '/forms').send({ title }).expect(201)).body.data;

  it('POST /forms는 DRAFT 폼을 만들고 만든 사람이 OWNER', async () => {
    const form = await create('  첫 폼  ');
    expect(form).toMatchObject({
      title: '첫 폼',
      status: 'DRAFT',
      revision: 1,
    });
    const res = await call(owner, 'get', `/forms/${form.id}`).expect(200);
    expect(res.body.data).toMatchObject({ id: form.id, role: 'OWNER' });
    expect(res.headers.etag).toBe('"1"');
  });

  it('제목이 비었거나 120자를 넘으면 400', async () => {
    for (const title of ['  ', 'a'.repeat(121)]) {
      const res = await call(owner, 'post', '/forms')
        .send({ title })
        .expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
    }
  });

  it('잘못된 templateId·coverFileId는 무시하지 않고 400', async () => {
    await call(owner, 'post', '/forms')
      .send({ title: '폼', templateId: 0 })
      .expect(400);
    const { id } = await create();
    await call(owner, 'patch', `/forms/${id}`)
      .set('If-Match', '"1"')
      .send({ coverFileId: 1 })
      .expect(400);
  });

  it('GET /forms는 내 폼만 scope·keyword로 거르고 meta를 채운다', async () => {
    await create('목록-A');
    await create('목록_B');
    const res = await call(
      owner,
      'get',
      '/forms?scope=owned&keyword=목록&size=1',
    ).expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta).toEqual({ page: 1, size: 1, totalCount: 2 });
    // _는 와일드카드가 아니라 글자로 검색
    const exact = await call(owner, 'get', '/forms?keyword=목록_').expect(200);
    expect(exact.body.data.map((f: { title: string }) => f.title)).toEqual([
      '목록_B',
    ]);
    const none = await call(other, 'get', '/forms?keyword=목록').expect(200);
    expect(none.body.data).toEqual([]);
  });

  it('kind는 만들 때 정하고 고칠 수 없다', async () => {
    const survey = await create();
    expect(survey.kind).toBe('SURVEY');
    const res = await call(owner, 'post', '/forms')
      .send({ title: '신청', kind: 'APPLICATION' })
      .expect(201);
    const found = await call(owner, 'get', `/forms/${res.body.data.id}`);
    expect(found.body.data.kind).toBe('APPLICATION');
    await call(owner, 'patch', `/forms/${res.body.data.id}`)
      .set('If-Match', found.headers.etag)
      .send({ kind: 'SURVEY' })
      .expect(400);
  });

  it('PATCH는 If-Match가 현재 revision일 때만 고치고 새 ETag를 준다', async () => {
    const { id } = await create();
    const patch = (ifMatch?: string) => {
      const req = call(owner, 'patch', `/forms/${id}`).send({ title: '바꿈' });
      return ifMatch ? req.set('If-Match', ifMatch) : req;
    };
    expect((await patch()).status).toBe(428);
    const ok = await patch('"1"').expect(200);
    expect(ok.body.data.title).toBe('바꿈');
    expect(ok.headers.etag).toBe('"2"');
    const stale = await patch('"1"').expect(409);
    expect(stale.body.error.code).toBe('REVISION_CONFLICT');
    expect(stale.body.error.details).toEqual({
      updatedBy: { id: expect.any(Number), name: expect.any(String) },
      updatedAt: expect.stringMatching(/Z$/),
    });
  });

  it('멤버가 아니면 404, 역할이 모자라면 403', async () => {
    const { id } = await create();
    await call(other, 'get', `/forms/${id}`).expect(404);
    // If-Match가 없어도 428보다 404가 먼저라 폼이 있는지 드러나지 않는다
    await call(other, 'patch', `/forms/${id}`).send({ title: 'x' }).expect(404);
    await db
      .getRepository(FormMember)
      .insert({ formId: id, userId: sessions[viewer].id, role: 'VIEWER' });
    await call(viewer, 'get', `/forms/${id}`).expect(200);
    await call(viewer, 'patch', `/forms/${id}`)
      .set('If-Match', '"1"')
      .send({ title: 'x' })
      .expect(403);
    await call(viewer, 'delete', `/forms/${id}`).expect(403);
    const shared = await call(viewer, 'get', '/forms?scope=shared').expect(200);
    expect(shared.body.data[0]).toMatchObject({ id, role: 'VIEWER' });
  });

  it('DELETE는 OWNER만 하고 멤버도 함께 지운다', async () => {
    const { id } = await create();
    await call(owner, 'delete', `/forms/${id}`).expect(204);
    await call(owner, 'get', `/forms/${id}`).expect(404);
    expect(await db.getRepository(FormMember).countBy({ formId: id })).toBe(0);
  });
});
