import {
  AuthenticationStorage,
  CurrentUser,
  type OidcTransaction,
} from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { Controller, Get, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { generateKeyPairSync, sign } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, Repository } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { DataGsmToken } from './../src/auth/datagsm-token.entity.js';
import { DATAGSM_ISSUER } from './../src/auth/datagsm.js';
import { OidcState } from './../src/auth/oidc-state.entity.js';
import { TypeOrmOidcStateStore } from './../src/auth/oidc-state.store.js';
import { decrypt } from './../src/auth/token-cipher.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const RESOURCE = 'https://oauth.resource.datagsm.kr';
const EMAIL = 'auth-e2e@gsm.hs.kr';
const DATAGSM_ID = 987654321;

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const b64 = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

// 가짜 DataGSM. 테스트마다 바꿔서 실패 상황을 만든다
let fake: { nonce: string; sub: string; tokenStatus: number };

function idToken() {
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({
    iss: DATAGSM_ISSUER,
    sub: EMAIL,
    aud: [process.env.DATAGSM_CLIENT_ID],
    nonce: fake.nonce,
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = sign('sha256', Buffer.from(input), privateKey);
  return `${input}.${signature.toString('base64url')}`;
}

async function fakeFetch(input: string | URL | Request): Promise<Response> {
  const url = input instanceof Request ? input.url : input.toString();
  if (url.endsWith('/.well-known/openid-configuration')) {
    return Response.json({
      issuer: DATAGSM_ISSUER,
      authorization_endpoint: `${DATAGSM_ISSUER}/v1/oauth/authorize`,
      token_endpoint: `${DATAGSM_ISSUER}/v1/oauth/token`,
      jwks_uri: `${DATAGSM_ISSUER}/v1/oauth/jwks`,
      userinfo_endpoint: `${RESOURCE}/userinfo`,
    });
  }
  if (url.endsWith('/jwks')) {
    // 실제 DataGSM처럼 use·alg가 null
    const jwk = publicKey.export({ format: 'jwk' });
    return Response.json({
      keys: [{ ...jwk, kid: 'k1', use: null, alg: null }],
    });
  }
  if (url.endsWith('/token')) {
    if (fake.tokenStatus === 429) {
      // 본문에 error가 있어도 RATE_LIMITED로 분류해야 한다
      return Response.json(
        { error: 'slow_down' },
        { status: 429, headers: { 'Retry-After': '30' } },
      );
    }
    if (fake.tokenStatus !== 200) {
      return Response.json({}, { status: fake.tokenStatus });
    }
    return Response.json({
      access_token: 'access',
      token_type: 'Bearer',
      refresh_token: 'refresh-secret',
      id_token: idToken(),
    });
  }
  return Response.json({
    sub: fake.sub,
    id: DATAGSM_ID,
    email: EMAIL,
    status: 'ACTIVE',
    objectType: 'STUDENT',
    student: {
      id: 77,
      name: '테스트',
      role: 'GENERAL_STUDENT',
      studentNumber: 1101,
      grade: 1,
      classNum: 1,
    },
    teacher: null,
  });
}

// 로그인이 필요한 GET 라우트 (CSRF 쿠키 재발급 확인용)
@Controller('probe')
class ProbeController {
  @Get()
  me(@CurrentUser('id') id: number) {
    return { id };
  }
}

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    vi.stubGlobal('fetch', fakeFetch);
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app
      .get(DataSource)
      .getRepository(User)
      .delete({ datagsmId: String(DATAGSM_ID) });
    await app.close();
    vi.unstubAllGlobals();
  });

  const cookiesOf = (res: request.Response): string[] =>
    [res.headers['set-cookie'] ?? []].flat();
  const pair = (cookies: string[], name: string) =>
    cookies.find((c) => c.startsWith(`${name}=`))!.split(';')[0];

  async function startLogin(query = '') {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/auth/login${query}`)
      .expect(302);
    const url = new URL(res.headers.location);
    fake = {
      nonce: url.searchParams.get('nonce')!,
      sub: EMAIL,
      tokenStatus: 200,
    };
    return {
      url,
      cookie: pair(cookiesOf(res), '__Host-oidc_tx'),
      state: url.searchParams.get('state')!,
    };
  }

  const failed = (code: string) =>
    new URL(`/login?error=${code}`, process.env.FRONTEND_URL).href;
  const callback = (
    login: { cookie: string; state: string },
    query: Record<string, string> = { code: 'code', state: login.state },
  ) =>
    request(app.getHttpServer())
      .get('/api/v1/auth/callback')
      .query(query)
      .set('Cookie', login.cookie);

  it('로그인 → 콜백 → CSRF 검사 → 로그아웃', async () => {
    const login = await startLogin('?redirect=/forms/1?tab=a');
    expect(login.url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(login.url.searchParams.get('scope')).toContain('openid');

    const res = await callback(login).expect(302);
    expect(res.headers.location).toBe(
      new URL('/forms/1?tab=a', process.env.FRONTEND_URL).href,
    );
    const cookies = cookiesOf(res);
    const session = cookies.find((c) => c.startsWith('__Host-sid='))!;
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/Secure/);
    expect(session).toMatch(/SameSite=Lax/i);
    const sid = pair(cookies, '__Host-sid');
    const csrf = pair(cookies, '__Host-csrf').split('=')[1];

    const db = app.get(DataSource);
    const user = await db
      .getRepository(User)
      .findOneByOrFail({ datagsmId: String(DATAGSM_ID) });
    expect(user.studentNumber).toBe(1101);
    expect(user.datagsmStudentId).toBe('77');
    const token = await db
      .getRepository(DataGsmToken)
      .findOneByOrFail({ userId: user.id });
    expect(
      decrypt(token.refreshTokenEncrypted, process.env.TOKEN_ENCRYPTION_KEY!),
    ).toBe('refresh-secret');

    // 같은 콜백은 한 번만
    const replay = await callback(login).expect(302);
    expect(replay.headers.location).toBe(failed('STATE_MISMATCH'));

    // CSRF 쿠키를 잃으면 로그인한 다음 요청에서 다시 받는다
    const probe = await request(app.getHttpServer())
      .get('/api/v1/probe')
      .set('Cookie', sid)
      .expect(200);
    expect(probe.body.data.id).toBe(user.id);
    expect(pair(cookiesOf(probe), '__Host-csrf')).toBe(`__Host-csrf=${csrf}`);

    const logout = () =>
      request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Cookie', sid);
    expect((await logout().expect(403)).body.error.code).toBe('FORBIDDEN');
    await logout().set('X-CSRF-Token', 'wrong').expect(403);
    // 다른 출처의 쓰기 요청은 토큰이 맞아도 거부
    await logout()
      .set('X-CSRF-Token', csrf)
      .set('Origin', 'https://evil.example')
      .set('Sec-Fetch-Site', 'cross-site')
      .expect(403);
    const done = await logout().set('X-CSRF-Token', csrf).expect(204);
    const cleared = cookiesOf(done).find((c) => c.startsWith('__Host-csrf=;'))!;
    expect(Date.parse(/Expires=([^;]+)/.exec(cleared)![1])).toBeLessThan(
      Date.now(),
    );
    const after = await logout().set('X-CSRF-Token', csrf).expect(401);
    expect(after.body.error.code).toBe('UNAUTHENTICATED');
  });

  it.each([
    ['세션 없음', undefined],
    ['만료·위조된 세션', `__Host-sid=${'a'.repeat(43)}`],
  ])('%s 로그아웃은 CSRF 헤더 없이도 401', async (_, cookie) => {
    const req = request(app.getHttpServer()).post('/api/v1/auth/logout');
    const res = await (cookie ? req.set('Cookie', cookie) : req).expect(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('허용되지 않은 redirect는 400', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/auth/login')
      .query({ redirect: '//evil.example' })
      .expect(400);
    expect(res.body.error.code).toBe('INVALID_REDIRECT');
  });

  it('다른 브라우저(트랜잭션 쿠키 없음)의 콜백은 400', async () => {
    const login = await startLogin();
    const res = await callback({ ...login, cookie: 'x=1' }).expect(302);
    expect(res.headers.location).toBe(failed('STATE_MISMATCH'));
  });

  it('DataGSM이 돌려보낸 오류(동의 거부)는 401', async () => {
    const login = await startLogin();
    const res = await callback(login, {
      error: 'access_denied',
      state: login.state,
    }).expect(302);
    expect(res.headers.location).toBe(failed('OAUTH_FAILED'));
  });

  it.each([
    ['code 없음', { state: 's' }],
    ['state 없음', { code: 'c' }],
  ])('콜백에 %s: JSON 대신 로그인 화면으로', async (_, query) => {
    const login = await startLogin();
    const res = await callback(login, query).expect(302);
    expect(res.headers.location).toBe(failed('OAUTH_FAILED'));
  });

  it.each([
    ['nonce 불일치', () => (fake.nonce = 'other'), 'OAUTH_FAILED'],
    ['userinfo sub 불일치', () => (fake.sub = 'x'), 'OAUTH_FAILED'],
    ['코드 거부', () => (fake.tokenStatus = 400), 'OAUTH_FAILED'],
    ['호출 한도', () => (fake.tokenStatus = 429), 'RATE_LIMITED'],
    ['DataGSM 장애', () => (fake.tokenStatus = 503), 'UPSTREAM_ERROR'],
  ])('콜백 실패: %s', async (_, breakIt, code) => {
    const login = await startLogin();
    breakIt();
    const res = await callback(login).expect(302);
    expect(res.headers.location).toBe(failed(code));
    expect(cookiesOf(res).join()).not.toContain('__Host-sid=');
  });

  describe('oidc_states 저장소 계약', () => {
    const repo = () =>
      app.get<Repository<OidcState>>(getRepositoryToken(OidcState));
    const storage = {
      registerSource: () => {},
    } as unknown as AuthenticationStorage;
    const cases = authenticationStoreContract(
      async () => {
        await repo().clear();
        const store = new TypeOrmOidcStateStore(repo(), storage);
        store.maxPending = 3;
        return { oidcStates: store };
      },
      { contracts: ['oidcStates'], concurrent: true, maxPending: 3 },
    );
    it.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => c.run());

    it('link 없는 트랜잭션은 필드를 비워서 돌려준다', async () => {
      await repo().clear();
      const store = new TypeOrmOidcStateStore(repo(), storage);
      const now = Date.now();
      const tx: OidcTransaction = {
        state: 's'.repeat(43),
        provider: 'datagsm',
        codeVerifier: 'v',
        createdAt: new Date(now),
        expiresAt: new Date(now + 60_000),
      };
      await store.saveOidcState(tx);
      expect(await store.consumeOidcState(tx.state)).toEqual(tx);
      expect(await store.consumeOidcState(tx.state)).toBeUndefined();
    });
  });
});
