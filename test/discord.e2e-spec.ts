import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { TypeOrmOidcStateStore } from './../src/auth/oidc-state.store.js';
import { Session } from './../src/auth/session.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const REDIRECT = 'http://localhost:3000/api/v1/users/me/discord/callback';
// AppModule을 읽는 순간 env가 검증되므로 import보다 먼저 넣는다
vi.hoisted(() => {
  Object.assign(process.env, {
    DISCORD_CLIENT_ID: 'discord-client',
    DISCORD_CLIENT_SECRET: 'discord-secret',
    DISCORD_REDIRECT_URI:
      'http://localhost:3000/api/v1/users/me/discord/callback',
    DISCORD_BOT_TOKEN: 'bot-token',
    DISCORD_GUILD_ID: '1000',
  });
});

const DATAGSM_IDS = ['987654340', '987654341'];
const DISCORD_ID = '123456789012345678';

// 가짜 Discord. 테스트마다 바꿔서 실패 상황을 만든다
let fake: {
  id: string;
  member: boolean;
  tokenStatus: number;
  onMember?: () => Promise<void>;
};

async function fakeFetch(url: string | URL): Promise<Response> {
  const path = new URL(url).pathname;
  if (path.endsWith('/oauth2/token')) {
    return Response.json(
      { access_token: 'access', token_type: 'Bearer' },
      { status: fake.tokenStatus, headers: { 'Retry-After': '30' } },
    );
  }
  if (path.endsWith('/users/@me')) return Response.json({ id: fake.id });
  await fake.onMember?.();
  return fake.member
    ? Response.json({})
    : Response.json({ code: 10007 }, { status: 404 });
}

describe('Discord (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let sids: string[];
  let ids: number[];

  beforeAll(async () => {
    vi.stubGlobal('fetch', fakeFetch);
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    db = app.get(DataSource);
  });

  const clear = () =>
    db.getRepository(User).delete({ datagsmId: In(DATAGSM_IDS) });

  beforeEach(async () => {
    fake = { id: DISCORD_ID, member: true, tokenStatus: 200 };
    await clear();
    sids = [];
    ids = [];
    for (const [i, datagsmId] of DATAGSM_IDS.entries()) {
      const { id } = await db.getRepository(User).save({
        datagsmId,
        email: `discord-e2e-${i}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        name: '테스트',
        studentRole: 'GENERAL_STUDENT' as const,
        studentNumber: 1101 + i,
        grade: 1,
        classNum: 1,
        syncedAt: new Date(),
      });
      const sid = randomBytes(32).toString('base64url');
      await db.getRepository(Session).insert({
        tokenHash: createHash('sha256').update(sid).digest('base64url'),
        userId: id,
        expiresAt: new Date(Date.now() + 60_000),
      });
      sids.push(sid);
      ids.push(id);
    }
  });

  afterAll(async () => {
    await clear();
    await app.close();
    vi.unstubAllGlobals();
  });

  const session = (i: number) => `__Host-sid=${sids[i]}`;
  const get = (path: string, i = 0) =>
    request(app.getHttpServer())
      .get(`/api/v1/users/me${path}`)
      .set('Cookie', session(i));

  async function authorize(i = 0) {
    const res = await get('/discord/authorize', i).expect(302);
    const url = new URL(res.headers.location);
    const tx = [res.headers['set-cookie']]
      .flat()
      .find((c) => c.startsWith('__Host-oidc_tx='))!
      .split(';')[0];
    return { url, tx, state: url.searchParams.get('state')! };
  }

  const callback = (
    { tx, state }: { tx: string; state: string },
    i = 0,
    query: Record<string, string> = { code: 'code', state },
  ) =>
    request(app.getHttpServer())
      .get('/api/v1/users/me/discord/callback')
      .query(query)
      .set('Cookie', `${session(i)}; ${tx}`);

  const link = async (i = 0) => callback(await authorize(i), i);

  it('연동 → 상태 조회 → 해제', async () => {
    const started = await authorize();
    expect(started.url.origin).toBe('https://discord.com');
    expect(started.url.searchParams.get('scope')).toBe('identify');
    expect(started.url.searchParams.get('redirect_uri')).toBe(REDIRECT);

    const done = await callback(started).expect(302);
    expect(done.headers.location).toBe(
      new URL('/settings', process.env.FRONTEND_URL).href,
    );
    const linked = await get('/discord').expect(200);
    expect(linked.body.data).toEqual({
      linked: true,
      linkedAt: expect.any(String),
      inGuild: true,
      dmEnabled: true,
    });
    expect((await get('')).body.data.discordLinked).toBe(true);
    expect((await callback(started).expect(400)).body.error.code).toBe(
      'STATE_MISMATCH',
    );

    fake.member = false;
    expect((await get('/discord')).body.data.inGuild).toBe(false);

    await request(app.getHttpServer())
      .delete('/api/v1/users/me/discord')
      .set('Cookie', session(0))
      .set('X-CSRF-Token', csrfToken(sids[0]))
      .expect(204);
    expect((await get('/discord')).body.data).toEqual({
      linked: false,
      linkedAt: null,
      inGuild: false,
      dmEnabled: false,
    });
  });

  it('다른 계정에 연결된 Discord는 409이고 기존 연결은 그대로다', async () => {
    expect((await link(0)).status).toBe(302);
    const res = await link(1);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DISCORD_ALREADY_LINKED');
    expect((await get('/discord', 0)).body.data.linked).toBe(true);
    expect((await get('/discord', 1)).body.data.linked).toBe(false);
  });

  it('서버 미참여, 토큰 교환 실패, 승인 취소는 저장하지 않는다', async () => {
    fake.member = false;
    const outsider = await link();
    expect(outsider.status).toBe(403);
    expect(outsider.body.error.code).toBe('NOT_IN_GUILD');
    fake = { ...fake, member: true, tokenStatus: 400 };
    const failed = await link();
    expect(failed.status).toBe(400);
    expect(failed.body.error.code).toBe('OAUTH_FAILED');
    const started = await authorize();
    const cancelled = await callback(started, 0, {
      error: 'access_denied',
    }).expect(302);
    expect(cancelled.headers.location).toContain('discord=cancelled');
    expect((await get('/discord')).body.data.linked).toBe(false);
  });

  const unlink = () =>
    request(app.getHttpServer())
      .delete('/api/v1/users/me/discord')
      .set('Cookie', session(0))
      .set('X-CSRF-Token', csrfToken(sids[0]))
      .then((res) => res);

  it('해제하면 그 전에 시작한 연동은 저장되지 않는다', async () => {
    const started = await authorize();
    expect((await unlink()).status).toBe(204);
    const res = await callback(started).expect(400);
    expect(res.body.error.code).toBe('STATE_MISMATCH');
    expect((await get('/discord')).body.data.linked).toBe(false);
  });

  it('콜백 처리 중에 해제해도 연동이 남지 않는다', async () => {
    let pending: Promise<request.Response>;
    fake.onMember = async () => {
      fake.onMember = undefined;
      pending = unlink();
      await setTimeout(300);
    };
    expect((await link()).status).toBe(302);
    expect((await pending!).status).toBe(204);
    expect((await get('/discord')).body.data.linked).toBe(false);
  });

  it('시작 처리 중에 해제해도 그 state로는 연동되지 않는다', async () => {
    const store = app.get(TypeOrmOidcStateStore);
    const save = store.saveOidcState.bind(store);
    let pending: Promise<request.Response>;
    vi.spyOn(store, 'saveOidcState').mockImplementationOnce(async (tx) => {
      pending = unlink();
      await setTimeout(300);
      await save(tx);
    });
    const started = await authorize();
    expect((await pending!).status).toBe(204);
    const res = await callback(started).expect(400);
    expect(res.body.error.code).toBe('STATE_MISMATCH');
  });

  it('승인하는 사이에 졸업하면 연동되지 않는다', async () => {
    const started = await authorize();
    await db.getRepository(User).update(ids[0], { studentRole: 'GRADUATE' });
    const res = await callback(started).expect(403);
    expect(res.body.error.code).toBe('NOT_ELIGIBLE');
    expect((await get('/discord')).body.data.linked).toBe(false);
  });

  it('Discord 호출 한도는 429와 Retry-After', async () => {
    fake.tokenStatus = 429;
    const res = await link();
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBe('30');
  });

  it('남이 시작한 연동은 끝낼 수 없다', async () => {
    const started = await authorize(0);
    const res = await callback(started, 1).expect(400);
    expect(res.body.error.code).toBe('OAUTH_FAILED');
    expect((await get('/discord', 1)).body.data.linked).toBe(false);
  });

  it('재학생이 아니면 시작할 수 없고, 로그인 없이는 401', async () => {
    await db.getRepository(User).update(ids[0], { studentRole: 'GRADUATE' });
    const res = await get('/discord/authorize').expect(403);
    expect(res.body.error.code).toBe('NOT_ELIGIBLE');
    await request(app.getHttpServer())
      .get('/api/v1/users/me/discord/authorize')
      .expect(401);
  });
});
