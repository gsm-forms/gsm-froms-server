import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { Session } from './../src/auth/session.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

describe('App (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
  });

  it('성공 응답은 { data, meta }', () => {
    return request(app.getHttpServer())
      .get('/api/v1')
      .expect(200)
      .expect({ data: 'Hello World!', meta: {} });
  });

  it('/health는 로그인 없이 DB까지 확인', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect({ data: { status: 'ok' }, meta: {} });
  });

  it('없는 경로는 { error }', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/nope')
      .expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('깨진 JSON은 VALIDATION_FAILED', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('/docs-json (GET)', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    expect(res.body.info.title).toBe('GSM Forms API');
    expect(res.body.paths['/api/v1']).toBeDefined();
  });

  it('모든 API에 설명과 보안 스키마가 있다', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    const missing: string[] = [];
    for (const [path, item] of Object.entries<Record<string, any>>(
      res.body.paths,
    )) {
      for (const [method, op] of Object.entries<any>(item)) {
        if (!op.summary) missing.push(`${method.toUpperCase()} ${path}`);
      }
    }
    expect(missing).toEqual([]);
    expect(res.body.servers.map((s: { url: string }) => s.url)).toEqual([
      '/',
      new URL(process.env.FRONTEND_URL!).origin,
    ]);
    expect(Object.keys(res.body.components.securitySchemes)).toEqual([
      'session',
      'csrf',
    ]);
  });

  it('문서의 로그인 필요 여부가 실제와 같다', async () => {
    const server = app.getHttpServer();
    const { paths } = (await request(server).get('/docs-json').expect(200))
      .body;
    const documented: string[] = [];
    const actual: string[] = [];
    for (const [path, item] of Object.entries<Record<string, any>>(paths)) {
      for (const [method, op] of Object.entries<any>(item)) {
        const key = `${method.toUpperCase()} ${path}`;
        // 빈 요구 사항({})이 있으면 로그인하지 않아도 된다는 뜻이다
        if (op.security?.every((s: object) => Object.keys(s).length)) {
          documented.push(key);
        }
        // 잘못된 redirect라 로그인 시작이 DataGSM을 부르기 전에 400으로 끝난다
        const url = `${path.replace(/\{\w+\}/g, '1')}?redirect=//`;
        const res = await (request(server) as any)[method](url);
        if (res.status === 401) actual.push(key);
      }
    }
    expect(actual.length).toBeGreaterThan(0);
    expect(documented).toEqual(actual);
  });

  it('마이그레이션으로 만든 users·sessions 제약', async () => {
    const dataSource = app.get(DataSource);
    const users = dataSource.getRepository(User);
    const sessions = dataSource.getRepository(Session);
    const data = {
      datagsmId: '5000000000', // int 범위(2^32)를 넘는 값
      email: 'e2e@example.com',
      status: 'ACTIVE' as const,
      syncedAt: new Date(),
    };
    await users.delete({ datagsmId: data.datagsmId });
    const user = await users.save(users.create(data));
    expect((await users.findOneByOrFail({ id: user.id })).datagsmId).toBe(
      data.datagsmId,
    );
    await expect(users.insert(data)).rejects.toThrow(/Duplicate entry/);

    const tokenHash = 'a'.repeat(64);
    await sessions.insert({
      tokenHash,
      userId: user.id,
      expiresAt: new Date(),
    });
    await users.delete(user.id);
    expect(await sessions.findOneBy({ tokenHash })).toBeNull();
  });

  afterEach(async () => {
    await app.close();
  });
});
