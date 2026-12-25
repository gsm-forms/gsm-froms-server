import { INestApplication } from '@nestjs/common';
import { type Lock, Locks } from '@nestjs/locks';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { DataGsmToken } from './../src/auth/datagsm-token.entity.js';
import { Session } from './../src/auth/session.entity.js';
import { decrypt, encrypt } from './../src/auth/token-cipher.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';
import { UsersService } from './../src/users/users.service.js';

const DATAGSM_ID = 987654322;
const key = () => process.env.TOKEN_ENCRYPTION_KEY!;

// 가짜 DataGSM
let tokenReply: () => Response | Promise<Response>;
let userinfoReply: () => Response | Promise<Response>;
let sentRefreshTokens: string[];

const rotated = () =>
  Response.json({ access_token: 'access', refresh_token: 'refresh-2' });
const userinfo = (change: object = {}) =>
  Response.json({
    id: DATAGSM_ID,
    email: 'users-e2e@gsm.hs.kr',
    status: 'ACTIVE',
    objectType: 'STUDENT',
    student: {
      name: '새이름',
      role: 'GENERAL_STUDENT',
      studentNumber: 2101,
      grade: 2,
      classNum: 1,
    },
    ...change,
  });

describe('Users (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let userId: number;
  const sid = randomBytes(32).toString('base64url');
  const cookie = `__Host-sid=${sid}`;

  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (!url.endsWith('/token')) return userinfoReply();
      const body = init.body as URLSearchParams;
      sentRefreshTokens.push(body.get('refresh_token')!);
      return tokenReply();
    });
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    db = app.get(DataSource);
  });

  beforeEach(async () => {
    const users = db.getRepository(User);
    await users.delete({ datagsmId: String(DATAGSM_ID) });
    ({ id: userId } = await users.save({
      datagsmId: String(DATAGSM_ID),
      email: 'users-e2e@gsm.hs.kr',
      status: 'ACTIVE' as const,
      objectType: 'STUDENT' as const,
      name: '옛이름',
      studentRole: 'GENERAL_STUDENT' as const,
      studentNumber: 1101,
      grade: 1,
      classNum: 1,
      syncedAt: new Date('2026-01-01T00:00:00Z'),
    }));
    await db.getRepository(Session).insert({
      tokenHash: createHash('sha256').update(sid).digest('base64url'),
      userId,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await db.getRepository(DataGsmToken).insert({
      userId,
      refreshTokenEncrypted: encrypt('refresh-1', key()),
    });
    tokenReply = rotated;
    userinfoReply = () => userinfo();
    sentRefreshTokens = [];
  });

  afterAll(async () => {
    await db.getRepository(User).delete({ datagsmId: String(DATAGSM_ID) });
    await app.close();
    vi.unstubAllGlobals();
  });

  const refresh = () =>
    request(app.getHttpServer())
      .post('/api/v1/users/me/refresh')
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrfToken(sid));
  const storedToken = async () => {
    const row = await db.getRepository(DataGsmToken).findOneBy({ userId });
    return row && decrypt(row.refreshTokenEncrypted, key());
  };

  it('GET /users/me', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(res.body.data).toEqual({
      id: userId,
      name: '옛이름',
      email: 'users-e2e@gsm.hs.kr',
      studentNumber: 1101,
      grade: 1,
      classNum: 1,
      eligible: true,
      ineligibleReason: null,
      syncedAt: '2026-01-01T00:00:00.000Z',
      discordLinked: false,
    });
  });

  it('로그인 없이는 401, CSRF 토큰 없는 재조회는 403', async () => {
    const server = app.getHttpServer();
    const res = await request(server).get('/api/v1/users/me').expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    await request(server)
      .post('/api/v1/users/me/refresh')
      .set('Cookie', cookie)
      .expect(403);
    expect(sentRefreshTokens).toEqual([]);
  });

  it('재조회는 프로필과 refresh token을 갱신하고, 동시 요청은 한 번만 갱신한다', async () => {
    // 먼저 온 갱신이 끝난 뒤에 도착한 요청은 따로 갱신하므로, 셋 다 들어올 때까지 DataGSM 응답을 붙잡는다
    const service = app.get(UsersService);
    const original = service.refresh.bind(service);
    let arrived = 0;
    let open: () => void;
    const allArrived = new Promise<void>((resolve) => (open = resolve));
    vi.spyOn(service, 'refresh').mockImplementation((user) => {
      const running = original(user);
      if (++arrived === 3) open();
      return running;
    });
    tokenReply = async () => {
      await allArrived;
      return rotated();
    };
    const results = await Promise.all([refresh(), refresh(), refresh()]);
    for (const res of results) {
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ name: '새이름', grade: 2 });
    }
    expect(sentRefreshTokens).toEqual(['refresh-1']);
    expect(await storedToken()).toBe('refresh-2');
    vi.restoreAllMocks();
    await refresh().expect(200);
    expect(sentRefreshTokens).toEqual(['refresh-1', 'refresh-2']);
  });

  it('invalid_grant는 토큰을 지우고 REAUTH_REQUIRED', async () => {
    tokenReply = () =>
      Response.json({ error: 'invalid_grant' }, { status: 400 });
    expect((await refresh().expect(401)).body.error.code).toBe(
      'REAUTH_REQUIRED',
    );
    expect(await storedToken()).toBeNull();
    expect((await refresh().expect(401)).body.error.code).toBe(
      'REAUTH_REQUIRED',
    );
    expect(sentRefreshTokens).toEqual(['refresh-1']);
  });

  it('갱신 중에 다시 로그인해 저장된 토큰은 덮어쓰지 않는다', async () => {
    tokenReply = async () => {
      await db
        .getRepository(DataGsmToken)
        .update(
          { userId },
          { refreshTokenEncrypted: encrypt('from-login', key()) },
        );
      return rotated();
    };
    await refresh().expect(200);
    expect(await storedToken()).toBe('from-login');
  });

  it('갱신 중에 다시 로그인하면 invalid_grant여도 새 토큰으로 다시 갱신한다', async () => {
    tokenReply = async () => {
      tokenReply = rotated;
      await db
        .getRepository(DataGsmToken)
        .update(
          { userId },
          { refreshTokenEncrypted: encrypt('from-login', key()) },
        );
      return Response.json({ error: 'invalid_grant' }, { status: 400 });
    };
    await refresh().expect(200);
    expect(sentRefreshTokens).toEqual(['refresh-1', 'from-login']);
    expect(await storedToken()).toBe('refresh-2');
  });

  it('다른 인스턴스가 갱신 중이면 끝날 때까지 기다린다', async () => {
    const lock = await app.get(Locks).acquire(`datagsm-refresh:${userId}`);
    const pending = refresh().then((res) => res);
    await setTimeout(300);
    expect(sentRefreshTokens).toEqual([]);
    await lock!.release();
    expect((await pending).status).toBe(200);
    expect(sentRefreshTokens).toEqual(['refresh-1']);
  });

  it('잠금을 잃은 갱신은 refresh token을 보내지 않는다', async () => {
    vi.spyOn(app.get(Locks), 'withLock').mockImplementationOnce((_, run) =>
      Promise.resolve(run({ signal: AbortSignal.abort() } as Lock)),
    );
    await refresh().expect(502);
    expect(sentRefreshTokens).toEqual([]);
    expect(await storedToken()).toBe('refresh-1');
  });

  it('새 토큰 저장이 한 번 실패해도 다시 시도한다', async () => {
    vi.spyOn(
      app.get<Repository<DataGsmToken>>(getRepositoryToken(DataGsmToken)),
      'update',
    ).mockRejectedValueOnce(new Error('connection lost'));
    await refresh().expect(200);
    expect(await storedToken()).toBe('refresh-2');
    vi.restoreAllMocks();
  });

  it('재조회 중에 다시 로그인해 저장된 프로필은 되돌리지 않는다', async () => {
    userinfoReply = async () => {
      await db
        .getRepository(User)
        .update(userId, { studentRole: 'WITHDRAWN', syncedAt: new Date() });
      return userinfo(); // 탈퇴 전에 읽힌 응답
    };
    const res = await refresh().expect(200);
    expect(res.body.data.ineligibleReason).toBe('WITHDRAWN');
  });

  it.each<[string, () => Response, () => Response, number, string]>([
    [
      '토큰 서버 장애',
      () => new Response('', { status: 503 }),
      () => userinfo(),
      502,
      'refresh-1',
    ],
    [
      '연결 실패',
      () => {
        throw new TypeError('fetch failed');
      },
      () => userinfo(),
      502,
      'refresh-1',
    ],
    [
      '호출 한도',
      () => new Response('', { status: 429, headers: { 'Retry-After': '30' } }),
      () => userinfo(),
      429,
      'refresh-1',
    ],
    [
      'userinfo 장애',
      rotated,
      () => new Response('', { status: 500 }),
      502,
      'refresh-2',
    ],
    [
      '다른 계정의 userinfo',
      rotated,
      () => userinfo({ id: 1 }),
      502,
      'refresh-2',
    ],
  ])('재조회 실패: %s', async (_, token, info, status, kept) => {
    tokenReply = token;
    userinfoReply = info;
    const res = await refresh().expect(status);
    expect(res.body.error.code).toBe(
      status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR',
    );
    expect(await storedToken()).toBe(kept);
    const user = await db.getRepository(User).findOneByOrFail({ id: userId });
    expect(user.name).toBe('옛이름');
  });
});
