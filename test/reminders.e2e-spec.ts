import { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { csrfToken } from './../src/auth/csrf.js';
import { Session } from './../src/auth/session.entity.js';
import { DiscordLink } from './../src/discord/discord-link.entity.js';
import { DiscordService } from './../src/discord/discord.service.js';
import { Form } from './../src/forms/form.entity.js';
import { FormMember } from './../src/forms/form-member.entity.js';
import { NotificationSetting } from './../src/notifications/notification-setting.entity.js';
import { ReminderRecipient } from './../src/reminders/reminder-recipient.entity.js';
import { ReminderSchedule } from './../src/reminders/reminder-schedule.entity.js';
import { ReminderSender } from './../src/reminders/reminder-sender.service.js';
import { FormSubmission } from './../src/responses/form-submission.entity.js';
import { RosterStudent } from './../src/roster/roster-student.entity.js';
import { RosterSync } from './../src/roster/roster-sync.entity.js';
import { setupApp } from './../src/setup-app.js';
import { User } from './../src/users/user.entity.js';

vi.hoisted(() => {
  process.env.DISCORD_BOT_TOKEN = 'e2e-bot-token';
});

// 1: 폼 주인(연동 안 함), 2: 연동, 3: 연동했지만 DM 차단, 4: 연동 안 함
const NUMBERS = [1, 2, 3, 4];
const datagsmId = (n: number) => String(987654370 + n);

describe('Reminders (e2e)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let sid: string;
  let studentIds: number[];
  let syncId: number;
  const formIds: number[] = [];
  const sent: { channel: string; content: string }[] = [];

  // 채널별로 다음 응답을 바꿔 끼운다
  const replies: Record<string, (() => Response)[]> = {};

  const reply = (status: number, body: object) =>
    new Response(JSON.stringify(body), { status });

  beforeAll(async () => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      if (url.endsWith('/users/@me/channels')) {
        return reply(200, { id: body.recipient_id });
      }
      const channel = url.split('/').at(-2)!;
      const forced = replies[channel]?.shift();
      if (forced) return forced();
      if (channel === datagsmId(3)) return reply(403, { code: 50007 });
      sent.push({ channel, content: body.content });
      return reply(200, { id: '1' });
    });
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupApp(app);
    await app.init();
    // 발송은 테스트가 직접 돌린다
    const scheduler = app.get(SchedulerRegistry);
    for (const name of scheduler.getIntervals()) scheduler.deleteInterval(name);
    db = app.get(DataSource);
    const users = db.getRepository(User);
    for (const n of NUMBERS) await users.delete({ datagsmId: datagsmId(n) });
    const students = await db.getRepository(RosterStudent).save(
      NUMBERS.map((n) => ({
        datagsmId: datagsmId(n),
        name: `알림학생${n}`,
        studentNumber: 3200 + n,
        grade: 3,
        classNum: 2,
        active: true,
        syncedAt: new Date(),
      })),
    );
    studentIds = students.map((s) => s.id);
    for (const n of NUMBERS) {
      const { id } = await users.save({
        datagsmId: datagsmId(n),
        email: `reminders-e2e-${n}@gsm.hs.kr`,
        status: 'ACTIVE' as const,
        objectType: 'STUDENT' as const,
        name: `알림학생${n}`,
        studentRole: 'GENERAL_STUDENT' as const,
        studentNumber: 3200 + n,
        grade: 3,
        classNum: 2,
        syncedAt: new Date(),
      });
      if (n === 1) {
        sid = randomBytes(32).toString('base64url');
        await db.getRepository(Session).insert({
          tokenHash: createHash('sha256').update(sid).digest('base64url'),
          userId: id,
          expiresAt: new Date(Date.now() + 120_000),
        });
      }
      if (n === 2 || n === 3) {
        await db.getRepository(DiscordLink).insert({
          userId: id,
          discordId: datagsmId(n),
          linkedAt: new Date(),
        });
      }
    }
    ({ id: syncId } = await db.getRepository(RosterSync).save({
      state: 'SUCCEEDED' as const,
      startedAt: new Date(),
      finishedAt: new Date(),
    }));
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    if (formIds.length) await db.getRepository(Form).delete(formIds);
    await db.getRepository(RosterStudent).delete(studentIds);
    await db.getRepository(RosterSync).delete(syncId);
    for (const n of NUMBERS) {
      await db.getRepository(User).delete({ datagsmId: datagsmId(n) });
    }
    await app.close();
  });

  const call = (method: 'get' | 'post' | 'patch' | 'put', path: string) =>
    request(app.getHttpServer())
      [method](`/api/v1${path}`)
      .set('Cookie', `__Host-sid=${sid}`)
      .set('X-CSRF-Token', csrfToken(sid));

  const publish = async (settings?: object) => {
    const formId: number = (
      await call('post', '/forms').send({ title: '알림 폼' }).expect(201)
    ).body.data.id;
    formIds.push(formId);
    const sectionId = (
      await call('post', `/forms/${formId}/sections`)
        .send({ title: '섹션', order: 0 })
        .expect(201)
    ).body.data.id;
    await call('post', `/forms/${formId}/questions`)
      .send({ sectionId, type: 'SHORT_TEXT', title: '질문', order: 0 })
      .expect(201);
    if (settings) {
      const detail = await call('get', `/forms/${formId}`).expect(200);
      await call('patch', `/forms/${formId}/settings`)
        .set('If-Match', detail.headers.etag)
        .send(settings)
        .expect(200);
    }
    await call('put', `/forms/${formId}/audience`)
      .send({ type: 'CUSTOM', studentIds })
      .expect(200);
    await call('patch', `/forms/${formId}/status`)
      .send({ action: 'PUBLISH' })
      .expect(200);
    return formId;
  };

  const send = (formId: number, key: string) =>
    call('post', `/forms/${formId}/reminders`)
      .set('Idempotency-Key', key)
      .send({ confirm: true });

  const run = () => app.get(ReminderSender).run();
  const history = async (formId: number) =>
    (await call('get', `/forms/${formId}/reminders`).expect(200)).body.data;
  const deliver = async (formId: number) => {
    await run();
    const campaigns = await history(formId);
    expect(campaigns[0]?.status).toBe('COMPLETED');
    return campaigns;
  };
  /** 수동 캠페인을 만들고 학생별 결과를 보는 함수를 돌려준다 */
  const queue = async (formId: number) => {
    const { campaignId } = (await send(formId, randomUUID()).expect(202)).body
      .data;
    return async (n: number) => {
      const { status, reason, attempts } = await db
        .getRepository(ReminderRecipient)
        .findOneByOrFail({ campaignId, studentId: studentIds[n - 1] });
      return { status, reason, attempts };
    };
  };
  const changeStatus = (formId: number, action: string) =>
    call('patch', `/forms/${formId}/status`).send({ action }).expect(200);
  const userId = async (n: number) =>
    (await db.getRepository(User).findOneByOrFail({ datagsmId: datagsmId(n) }))
      .id;

  it('미제출자 중 연동한 학생에게 한 번만 보내고 결과를 남긴다', async () => {
    const formId = await publish();
    const { questions } = (await call('get', `/forms/${formId}/respond`)).body
      .data;
    await call('post', `/forms/${formId}/responses`)
      .set('Idempotency-Key', randomUUID())
      .send({
        version: 1,
        answers: [{ questionId: questions[0].id, value: '답' }],
      })
      .expect(201);

    const preview = await call('get', `/forms/${formId}/reminders/preview`);
    expect(preview.body.data).toMatchObject({
      targetCount: 4,
      submittedExcluded: 1,
      notLinked: 1,
      willSend: 2,
    });
    expect(preview.body.data.messagePreview).toContain('알림 폼');

    const key = randomUUID();
    const first = await send(formId, key).expect(202);
    const again = await send(formId, key).expect(202);
    expect(again.body.data).toEqual(first.body.data);
    expect(first.body.data).toMatchObject({ status: 'QUEUED', willSend: 2 });
    await call('post', `/forms/${formId}/reminders`)
      .send({ confirm: true })
      .expect(400);

    expect(await deliver(formId)).toMatchObject([
      { type: 'MANUAL', sent: 1, failed: 1, skipped: 0, notLinked: 1 },
    ]);
    expect(sent.map((m) => m.channel)).toEqual([datagsmId(2)]);
    expect(sent[0].content).toContain(`/forms/${formId}/respond`);

    const failed = await call(
      'get',
      `/forms/${formId}/reminders/${first.body.data.campaignId}?status=FAILED`,
    ).expect(200);
    expect(failed.body.data).toEqual([
      {
        studentId: studentIds[2],
        name: '알림학생3',
        status: 'FAILED',
        reason: 'DM_BLOCKED',
      },
    ]);
    const missing = await call(
      'get',
      `/forms/${formId}/non-submitters?dmStatus=SENT`,
    ).expect(200);
    expect(missing.body.data).toMatchObject([
      { studentId: studentIds[1], lastDmStatus: 'SENT' },
    ]);
  }, 30_000);

  it('예약 시각이 되면 한 번 보내고, 마감 뒤 시각은 거절한다', async () => {
    const closeAt = new Date(Date.now() + 3 * 86_400_000);
    const formId = await publish({ closeAt });
    const initial = await call('get', `/forms/${formId}/reminder-schedule`);
    expect(initial.body.data.enabled).toBe(false);
    expect(initial.body.data.sendAt).toContain('T09:00:00');

    const late = await call('put', `/forms/${formId}/reminder-schedule`)
      .send({ enabled: true, sendAt: closeAt })
      .expect(400);
    expect(late.body.error.code).toBe('SEND_AT_AFTER_CLOSE');
    await call('put', `/forms/${formId}/reminder-schedule`)
      .send({ enabled: true, sendAt: new Date(Date.now() + 60_000) })
      .expect(200);
    await db
      .getRepository(ReminderSchedule)
      .update(formId, { sendAt: new Date(Date.now() - 1000) });

    expect(await deliver(formId)).toMatchObject([
      { type: 'SCHEDULED', sent: 1, failed: 1, notLinked: 2 },
    ]);
    await app.get(ReminderSender).run();
    const list = await call('get', `/forms/${formId}/reminders`);
    expect(list.body.meta.totalCount).toBe(1);
  }, 30_000);

  it('익명 폼은 보낼 수 없다', async () => {
    const formId = await publish({ anonymity: 'CREATOR_ANONYMOUS' });
    const res = await send(formId, randomUUID()).expect(403);
    expect(res.body.error.code).toBe('ANONYMOUS_FORM');
  });

  it('발송 직전에 제출·대상 제외·연동 해제·마감된 학생을 뺀다', async () => {
    const before = sent.length;
    const submitted = await publish();
    const submittedResult = await queue(submitted);
    await db
      .getRepository(FormSubmission)
      .insert({ formId: submitted, userId: await userId(2) });

    const narrowed = await publish();
    const narrowedResult = await queue(narrowed);
    await call('put', `/forms/${narrowed}/audience`)
      .send({ type: 'CUSTOM', studentIds: [studentIds[0]] })
      .expect(200);

    const closed = await publish();
    const closedResult = await queue(closed);
    await changeStatus(closed, 'CLOSE');
    await run();
    expect(await submittedResult(2)).toMatchObject({
      status: 'SKIPPED',
      reason: 'SUBMITTED',
    });
    expect(await narrowedResult(2)).toMatchObject({
      status: 'SKIPPED',
      reason: 'NOT_TARGET',
    });
    expect(await closedResult(2)).toMatchObject({
      status: 'SKIPPED',
      reason: 'FORM_CLOSED',
    });

    const unlinked = await publish();
    const unlinkedResult = await queue(unlinked);
    const link = { userId: await userId(2), discordId: datagsmId(2) };
    await db.getRepository(DiscordLink).delete({ userId: link.userId });
    try {
      await run();
    } finally {
      await db
        .getRepository(DiscordLink)
        .insert({ ...link, linkedAt: new Date() });
    }
    expect(await unlinkedResult(2)).toMatchObject({
      status: 'SKIPPED',
      reason: 'UNLINKED',
    });
    expect(sent).toHaveLength(before);
  }, 30_000);

  it('DM 수신을 끈 학생에게는 보내지 않는다', async () => {
    const settings = db.getRepository(NotificationSetting);
    const id = await userId(2);
    const formId = await publish();
    const queued = await queue(formId);
    await settings.save({ userId: id, discordDm: false });
    try {
      // 캠페인을 만든 뒤에 꺼도 보내지 않는다
      await run();
      expect(await queued(2)).toMatchObject({
        status: 'SKIPPED',
        reason: 'OPTED_OUT',
      });
      const next = await publish();
      const preview = await call('get', `/forms/${next}/reminders/preview`);
      expect(preview.body.data).toMatchObject({ willSend: 1, notLinked: 2 });
      const res = await send(next, randomUUID()).expect(202);
      expect(res.body.data.willSend).toBe(1);
      await run();
      expect((await history(next))[0]).toMatchObject({ skipped: 1 });
    } finally {
      await settings.delete({ userId: id });
    }
  }, 30_000);

  it('일시정지한 폼은 보류했다가 재개하면 보낸다', async () => {
    const formId = await publish();
    const result = await queue(formId);
    await changeStatus(formId, 'PAUSE');
    await run();
    expect(await result(2)).toMatchObject({ status: 'PENDING' });
    await changeStatus(formId, 'RESUME');
    await run();
    expect(await result(2)).toMatchObject({ status: 'SENT' });
  }, 30_000);

  it('보내는 중에 죽은 건은 다시 보내지 않는다', async () => {
    const formId = await publish();
    const result = await queue(formId);
    await db
      .getRepository(ReminderRecipient)
      .update(
        { studentId: studentIds[1], status: 'PENDING' },
        { status: 'SENDING' },
      );
    const before = sent.length;
    await deliver(formId);
    expect(await result(2)).toMatchObject({
      status: 'FAILED',
      reason: 'UNKNOWN',
    });
    expect(sent).toHaveLength(before);
  }, 30_000);

  it('429면 모두 쉬었다가 다시 보내고, 세 번 걸리면 실패로 남긴다', async () => {
    const limited = (seconds: number) => () =>
      reply(429, { retry_after: seconds });
    const formId = await publish();
    const result = await queue(formId);
    const before = sent.length;
    replies[datagsmId(2)] = [limited(1)];
    await run();
    // 뒤의 학생도 시도하지 않는다
    expect(await result(2)).toEqual({
      status: 'PENDING',
      reason: null,
      attempts: 1,
    });
    expect(await result(3)).toMatchObject({ status: 'PENDING', attempts: 0 });
    await run();
    expect(await result(3)).toMatchObject({ status: 'PENDING' });
    await setTimeout(1100);
    await deliver(formId);
    expect(await result(2)).toMatchObject({ status: 'SENT' });
    expect(sent).toHaveLength(before + 1);

    const again = await publish();
    const failed = await queue(again);
    replies[datagsmId(2)] = [limited(0.01), limited(0.01), limited(0.01)];
    for (let i = 0; i < 4; i++) {
      await run();
      await setTimeout(50);
    }
    expect(await failed(2)).toEqual({
      status: 'FAILED',
      reason: 'RATE_LIMITED',
      attempts: 3,
    });
    expect(sent).toHaveLength(before + 1);
  }, 30_000);

  it('캠페인을 번갈아 보내고, 발송 중에 시각이 된 예약도 시작한다', async () => {
    const first = await publish();
    const scheduled = await publish();
    await queue(first);
    const before = sent.length;
    let due: Promise<unknown> | undefined;
    replies[datagsmId(2)] = [
      () => {
        // 첫 캠페인을 보내는 도중 예약 시각이 된다
        due = db.getRepository(ReminderSchedule).save({
          formId: scheduled,
          enabled: true,
          sendAt: new Date(Date.now() - 1000),
        });
        sent.push({ channel: datagsmId(2), content: `/forms/${first}/` });
        return reply(200, { id: '1' });
      },
    ];
    await run();
    await due;
    expect((await history(first))[0].status).toBe('COMPLETED');
    expect((await history(scheduled))[0]).toMatchObject({
      type: 'SCHEDULED',
      status: 'COMPLETED',
      sent: 1,
    });
    expect(sent.slice(before)).toHaveLength(2);

    const [a, b] = [await publish(), await publish()];
    await queue(a);
    await queue(b);
    const order: number[] = [];
    const original = app
      .get(DiscordService)
      .sendDm.bind(app.get(DiscordService));
    const spy = vi
      .spyOn(app.get(DiscordService), 'sendDm')
      .mockImplementation((id, content) => {
        order.push(Number(/forms\/(\d+)\//.exec(content)![1]));
        return original(id, content);
      });
    await run();
    spy.mockRestore();
    expect(order).toEqual([a, b, a, b]);
  }, 30_000);

  it('같은 폼은 한 시간 안에 같은 학생에게 다시 보내지 않는다', async () => {
    const formId = await publish();
    // 둘 다 보내기 전에 쌓인 캠페인은 발송 직전에 걸러진다
    const first = await queue(formId);
    const overlapped = await queue(formId);
    const before = sent.length;
    await run();
    expect(await first(2)).toMatchObject({ status: 'SENT' });
    expect(await overlapped(2)).toMatchObject({
      status: 'SKIPPED',
      reason: 'RECENTLY_SENT',
    });
    expect(sent).toHaveLength(before + 1);

    const later = await send(formId, randomUUID()).expect(202);
    expect(later.body.data.willSend).toBe(1); // DM을 막은 3번만 남는다
    await run();
    expect(sent).toHaveLength(before + 1);
    // 건너뛴 기록이 직전 발송 결과를 가리지 않는다
    const missing = await call(
      'get',
      `/forms/${formId}/non-submitters?dmStatus=SENT`,
    ).expect(200);
    expect(missing.body.data).toMatchObject([{ studentId: studentIds[1] }]);

    await db
      .getRepository(ReminderRecipient)
      .update(
        { studentId: studentIds[1], status: 'SENT' },
        { sentAt: new Date(Date.now() - 3_601_000) },
      );
    const again = await queue(formId);
    await run();
    expect(await again(2)).toMatchObject({ status: 'SENT' });
    expect(sent).toHaveLength(before + 2);
  }, 30_000);

  it('권한·마감·명단 상태에 따라 막는다', async () => {
    const formId = await publish();
    const me = { formId, userId: await userId(1) };
    const members = db.getRepository(FormMember);
    await members.update(me, { role: 'EDITOR' });
    await send(formId, randomUUID()).expect(403);
    await members.update(me, { role: 'RESULT_MANAGER' });
    await call('get', `/forms/${formId}/reminders/preview`).expect(200);
    await members.update(me, { role: 'OWNER' });
    await call('get', '/forms/4294967295/reminders').expect(404);
    await call('get', `/forms/${formId}/reminders/4294967295`).expect(404);

    const failed = await db.getRepository(RosterSync).save({
      state: 'FAILED' as const,
      startedAt: new Date(),
      finishedAt: new Date(),
    });
    try {
      const res = await send(formId, randomUUID()).expect(409);
      expect(res.body.error.code).toBe('ROSTER_UNVERIFIED');
    } finally {
      await db.getRepository(RosterSync).delete(failed.id);
    }

    const key = randomUUID();
    const first = await send(formId, key).expect(202);
    await changeStatus(formId, 'CLOSE');
    const res = await send(formId, randomUUID()).expect(410);
    expect(res.body.error.code).toBe('FORM_CLOSED');
    // 이미 받은 요청의 재시도는 마감 뒤에도 처음 결과를 준다
    expect((await send(formId, key).expect(202)).body).toEqual(first.body);
  }, 30_000);
});
