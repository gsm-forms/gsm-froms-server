import { LockNotAcquiredError, type Locks } from '@nestjs/locks';
import type { DataSource } from 'typeorm';
import type { DiscordService } from '../discord/discord.service.js';
import { submittedStudentIds } from '../publishing/submitted-students.js';
import { ReminderCampaign } from './reminder-campaign.entity.js';
import { ReminderRecipient } from './reminder-recipient.entity.js';
import { ReminderSender } from './reminder-sender.service.js';
import type { RemindersService } from './reminders.service.js';

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }));
vi.mock('../publishing/target-students.js', () => ({
  targetStudents: async () => [{ id: 2 }],
}));
vi.mock('../publishing/submitted-students.js', () => ({
  submittedStudentIds: vi.fn(),
}));
vi.mock('../discord/linked-students.js', () => ({
  linkedStudents: async () =>
    new Map([[2, { discordId: 'd', dmEnabled: true }]]),
}));
vi.mock('./last-dm-status.js', () => ({
  RECENTLY_SENT: 'RECENTLY_SENT',
  recentlySentStudentIds: async () => new Set(),
}));

/** 학생 한 명이 대기 중인 캠페인 하나 */
function setup(form: object = {}, attempts = 0) {
  vi.mocked(submittedStudentIds).mockReset().mockResolvedValue([]);
  let pending = true;
  const db = {
    findBy: vi.fn().mockResolvedValue([]),
    find: vi.fn(async () => [{ id: 9, formId: 7, status: 'QUEUED' }]),
    findOne: vi.fn(async () => (pending ? { studentId: 2, attempts } : null)),
    update: vi.fn(
      async (_: unknown, where: object | number, set: { status: string }) => {
        // 캠페인 한 명의 행이 최종 상태가 되면 대기에서 빠진다
        if (
          typeof where === 'object' &&
          'studentId' in where &&
          set.status !== 'SENDING'
        )
          pending = false;
        return { affected: 1 };
      },
    ),
  };
  const tx = {
    findOneByOrFail: vi.fn().mockResolvedValue({
      anonymity: 'NAMED',
      status: 'PUBLISHED',
      openAt: null,
      closeAt: null,
      ...form,
    }),
  };
  const sendDm = vi.fn().mockResolvedValue('SENT');
  const withLock = vi.fn((_: string, fn: (l: unknown) => unknown) =>
    fn({ signal: new AbortController().signal }),
  );
  const sender = new ReminderSender(
    {
      manager: db,
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    { withLock } as unknown as Locks,
    { sendDm } as unknown as DiscordService,
    { message: async () => '알림' } as unknown as RemindersService,
  );
  const saved = (set: object) =>
    expect(db.update).toHaveBeenCalledWith(
      ReminderRecipient,
      { campaignId: 9, studentId: 2 },
      set,
    );
  return { sender, db, sendDm, withLock, saved };
}

describe('ReminderSender', () => {
  it('보내고 캠페인을 끝낸다', async () => {
    const { sender, db, sendDm, saved } = setup();
    await sender.run();
    expect(sendDm).toHaveBeenCalledExactlyOnceWith('d', '알림');
    saved({ status: 'SENT' });
    expect(db.update).toHaveBeenCalledWith(ReminderCampaign, 9, {
      status: 'COMPLETED',
    });
  });

  it.each([
    [0, { status: 'PENDING', attempts: 1, sentAt: null }],
    [
      2,
      { status: 'FAILED', reason: 'RATE_LIMITED', attempts: 3, sentAt: null },
    ],
  ])('%i번 시도 뒤 호출 한도', async (attempts, set) => {
    const { sender, sendDm, saved } = setup({}, attempts);
    sendDm.mockResolvedValue({ retryAfter: 60 });
    await sender.run();
    await sender.run(); // 한도가 풀리기 전에는 다시 보내지 않는다
    expect(sendDm).toHaveBeenCalledOnce();
    saved(set);
  });

  it('보내기 직전에 이미 냈으면 건너뛴다', async () => {
    const { sender, sendDm, saved } = setup();
    vi.mocked(submittedStudentIds).mockResolvedValue([2]);
    await sender.run();
    expect(sendDm).not.toHaveBeenCalled();
    saved({ status: 'SKIPPED', reason: 'SUBMITTED' });
  });

  it('일시정지한 폼은 보류한다', async () => {
    const { sender, db, sendDm } = setup({ status: 'PAUSED' });
    await sender.run();
    expect(sendDm).not.toHaveBeenCalled();
    expect(db.update).toHaveBeenCalledOnce(); // 죽은 SENDING 정리뿐
  });

  it('다른 인스턴스가 잠금을 잡았으면 아무것도 하지 않는다', async () => {
    const { sender, db, withLock } = setup();
    withLock.mockRejectedValue(new LockNotAcquiredError('reminder-sender', 0));
    await sender.run();
    expect(db.update).not.toHaveBeenCalled();
  });
});
