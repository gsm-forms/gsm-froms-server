import type { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import type { FormAccess } from '../forms/form-access.service.js';
import { rosterState } from '../roster/roster-state.js';
import type { User } from '../users/user.entity.js';
import { ReminderCampaign } from './reminder-campaign.entity.js';
import { ReminderRecipient } from './reminder-recipient.entity.js';
import { RemindersService } from './reminders.service.js';

vi.mock('../roster/roster-state.js', () => ({
  rosterState: vi.fn(),
  rosterUnverified: () => new Error('명단 미확인'),
}));
vi.mock('../publishing/target-students.js', () => ({
  targetStudents: async () => [1, 2, 3, 4, 5].map((id) => ({ id })),
}));
vi.mock('../publishing/submitted-students.js', () => ({
  submittedStudentIds: async () => [1],
}));
vi.mock('../discord/linked-students.js', () => ({
  linkedStudents: async () =>
    new Map([
      [3, { dmEnabled: false }],
      [4, { dmEnabled: true }],
      [5, { dmEnabled: true }],
    ]),
}));
vi.mock('./last-dm-status.js', () => ({
  RECENTLY_SENT: 'RECENTLY_SENT',
  recentlySentStudentIds: async () => new Set([4]),
}));

const user = { id: 1 } as User;
const later = new Date('9999-01-01');

function setup(form: object = {}) {
  vi.mocked(rosterState)
    .mockReset()
    .mockResolvedValue({ status: 'VERIFIED' } as never);
  const tx = {
    findOneBy: vi.fn().mockResolvedValue({
      anonymity: 'NAMED',
      status: 'PUBLISHED',
      openAt: null,
      closeAt: null,
      ...form,
    }),
    save: vi.fn().mockResolvedValue({ id: 9 }),
    insert: vi.fn(),
    upsert: vi.fn(),
  };
  const access = { require: vi.fn() };
  const service = new RemindersService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
      manager: tx,
    } as unknown as DataSource,
    access as unknown as FormAccess,
    {} as ConfigService<Env, true>,
  );
  return { service, tx, access };
}

describe('RemindersService', () => {
  it('미제출자를 보낼 수 있는지에 따라 나눠 담는다', async () => {
    const { service, tx } = setup();
    await service.queue(tx as unknown as EntityManager, 7, 'MANUAL');
    expect(tx.save).toHaveBeenCalledWith(
      ReminderCampaign,
      expect.objectContaining({ willSend: 1 }),
    );
    expect(tx.insert).toHaveBeenCalledWith(ReminderRecipient, [
      { campaignId: 9, studentId: 2, status: 'NOT_LINKED' },
      { campaignId: 9, studentId: 3, status: 'SKIPPED', reason: 'OPTED_OUT' },
      {
        campaignId: 9,
        studentId: 4,
        status: 'SKIPPED',
        reason: 'RECENTLY_SENT',
      },
      { campaignId: 9, studentId: 5, status: 'PENDING' },
    ]);
  });

  it('권한이 없으면 보내지 않는다', async () => {
    const { service, tx, access } = setup();
    access.require.mockRejectedValue(new Error('권한 없음'));
    await expect(service.send(user, 7, 'k')).rejects.toThrow('권한 없음');
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('같은 키의 재시도는 만들지 않고 처음 결과를 준다', async () => {
    const { service, tx } = setup();
    tx.findOneBy.mockResolvedValue({ id: 9, willSend: 2 });
    await expect(service.send(user, 7, 'k')).resolves.toEqual({
      campaignId: 9,
      status: 'QUEUED',
      willSend: 2,
    });
    expect(tx.save).not.toHaveBeenCalled();
  });

  it.each([
    ['익명 폼', { anonymity: 'UNLINKED' }, 403],
    ['마감한 폼', { status: 'CLOSED' }, 410],
    ['일시정지한 폼', { status: 'PAUSED' }, 409],
  ])('%s은 보내지 않는다', async (_, form, status) => {
    const { service, tx } = setup(form);
    tx.findOneBy.mockResolvedValueOnce(null); // 같은 키의 캠페인 없음
    await expect(service.send(user, 7, 'k')).rejects.toMatchObject({ status });
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('오래된 명단으로는 보내지 않는다', async () => {
    const { service, tx } = setup();
    tx.findOneBy.mockResolvedValueOnce(null);
    vi.mocked(rosterState).mockResolvedValue({ status: 'PARTIAL' } as never);
    await expect(service.send(user, 7, 'k')).rejects.toThrow('명단 미확인');
    expect(tx.save).not.toHaveBeenCalled();
  });

  it.each([
    [new Date(0), 400],
    [new Date('9999-02-01'), 400],
  ])('발송 시각 %s은 예약할 수 없다', async (sendAt, status) => {
    const { service, tx } = setup({ closeAt: later });
    await expect(
      service.setSchedule(user, 7, { enabled: true, sendAt }),
    ).rejects.toMatchObject({ status });
    expect(tx.upsert).not.toHaveBeenCalled();
  });
});
