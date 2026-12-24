import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource, In } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { NotificationsService } from './../src/notifications/notifications.service.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

const DATAGSM_IDS = ['987654350', '987654351'];

describe('Notifications (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let sids: string[];
  let ids: number[];

  beforeAll(async () => {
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
    await clear();
    sids = [];
    ids = [];
    for (const [i, datagsmId] of DATAGSM_IDS.entries()) {
      const { id } = await db.getRepository(User).save({
        datagsmId,
        email: `notifications-e2e-${i}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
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
  });

  const send = (
    method: 'get' | 'post' | 'patch',
    path: string,
    i = 0,
    body?: object,
  ) => {
    const csrf = csrfToken(sids[i]);
    return request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sids[i]}; __Host-csrf=${csrf}`)
      .set('X-CSRF-Token', csrf)
      .send(body);
  };

  const notify = (dedupeKey: string, i = 0) =>
    app.get(NotificationsService).notify({
      userId: ids[i],
      type: 'TEST',
      title: dedupeKey,
      body: '본문',
      link: null,
      dedupeKey,
    });

  const list = async (query = '', i = 0) =>
    (await send('get', `/notifications${query}`, i).expect(200)).body;

  it('같은 일은 한 번만 남기고, 본인 것만 읽음 처리한다', async () => {
    await notify('a');
    await notify('a');
    await notify('b');
    await notify('a', 1);

    const { data, meta } = await list();
    expect(meta).toEqual({ page: 1, size: 20, totalCount: 2 });
    expect(data[0]).toEqual({
      id: expect.any(Number),
      type: 'TEST',
      title: 'b',
      body: '본문',
      link: null,
      read: false,
      createdAt: expect.any(String),
    });

    const path = `/notifications/${data[0].id}/read`;
    await send('patch', path, 1).expect(404);
    await send('patch', path).expect(204);
    await send('patch', path).expect(204);
    expect((await list('?unreadOnly=true')).data).toMatchObject([
      { title: 'a' },
    ]);
    expect((await list('?unreadOnly=false')).data).toHaveLength(2);

    await send('post', '/notifications/read-all').expect(204);
    expect((await list('?unreadOnly=true')).data).toEqual([]);
    expect((await list('?unreadOnly=true', 1)).data).toHaveLength(1);
  });

  it('보낸 설정만 바꾸고, inApp을 끄면 알림을 남기지 않는다', async () => {
    const path = '/users/me/notification-settings';
    const settings = async (i = 0) =>
      (await send('get', path, i).expect(200)).body.data;
    expect(await settings()).toEqual({ inApp: true, discordDm: true });

    await send('patch', path, 0, {}).expect(400);
    await send('patch', path, 0, { inApp: 'false' }).expect(400);
    await send('patch', path, 0, { discordDm: false }).expect(200);
    const res = await send('patch', path, 0, { inApp: false }).expect(200);
    expect(res.body.data).toEqual({ inApp: false, discordDm: false });
    expect(await settings(1)).toEqual({ inApp: true, discordDm: true });

    await notify('a');
    expect((await list()).data).toEqual([]);
  });
});
