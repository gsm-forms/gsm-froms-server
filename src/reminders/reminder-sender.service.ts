import { Injectable, Logger } from '@nestjs/common';
import { LockNotAcquiredError, Locks } from '@nestjs/locks';
import { Interval } from '@nestjs/schedule';
import { setTimeout } from 'node:timers/promises';
import { DataSource, LessThanOrEqual, Not } from 'typeorm';
import { DiscordService } from '../discord/discord.service.js';
import { linkedStudents } from '../discord/linked-students.js';
import { Form } from '../forms/form.entity.js';
import { effectiveStatus, isClosed } from '../publishing/publishing.rules.js';
import { submittedStudentIds } from '../publishing/submitted-students.js';
import { targetStudents } from '../publishing/target-students.js';
import { rosterState } from '../roster/roster-state.js';
import { RECENTLY_SENT, recentlySentStudentIds } from './last-dm-status.js';
import { ReminderCampaign } from './reminder-campaign.entity.js';
import { ReminderRecipient } from './reminder-recipient.entity.js';
import { ReminderSchedule } from './reminder-schedule.entity.js';
import { RemindersService } from './reminders.service.js';

// 봇이 DM을 몰아 보내다 제한되지 않도록 띄운다
const GAP_MS = 1000;
const MAX_ATTEMPTS = 3;

/** 예약 시각이 된 캠페인을 만들고, 대기 중인 DM을 보낸다. DB 잠금으로 한 인스턴스만 돈다 */
@Injectable()
export class ReminderSender {
  private readonly logger = new Logger(ReminderSender.name);
  // 호출 한도가 풀리는 시각. shortcut: 메모리에 두므로 재시작하면 잊고 429를 한 번 더 받는다. 인스턴스를 늘리면 DB로 옮긴다
  private resumeAt = 0;

  constructor(
    private readonly dataSource: DataSource,
    private readonly locks: Locks,
    private readonly discord: DiscordService,
    private readonly reminders: RemindersService,
  ) {}

  @Interval(10_000)
  async run(): Promise<void> {
    try {
      await this.locks.withLock('reminder-sender', ({ signal }) =>
        this.deliver(signal),
      );
    } catch (error) {
      if (!(error instanceof LockNotAcquiredError)) this.logger.error(error);
    }
  }

  /** 캠페인마다 한 명씩 번갈아 보낸다. 큰 캠페인이 다른 폼의 발송과 예약을 막지 않는다 */
  private async deliver(signal: AbortSignal) {
    const db = this.dataSource.manager;
    // 보내는 중에 죽은 건은 갔는지 알 수 없다. 두 번 보내지 않도록 실패로 남긴다
    await db.update(
      ReminderRecipient,
      { status: 'SENDING' },
      { status: 'FAILED', reason: 'UNKNOWN' },
    );
    let progressed = true;
    while (progressed) {
      progressed = false;
      await this.queueDue();
      const campaigns = await db.find(ReminderCampaign, {
        where: { status: Not('COMPLETED') },
        order: { id: 'ASC' },
      });
      for (const campaign of campaigns) {
        if (signal.aborted || Date.now() < this.resumeAt) return;
        if (await this.step(campaign)) progressed = true;
      }
    }
  }

  private async queueDue() {
    const due = await this.dataSource.manager.findBy(ReminderSchedule, {
      enabled: true,
      sendAt: LessThanOrEqual(new Date()),
    });
    for (const { formId } of due) {
      await this.dataSource.transaction(async (tx) => {
        const form = await tx.findOneByOrFail(Form, { id: formId });
        const status = effectiveStatus(form, new Date());
        const cancelled = form.anonymity !== 'NAMED' || isClosed(status);
        // 아직 안 열렸거나 명단을 확인하지 못했으면 다음에 다시 본다
        if (
          !cancelled &&
          (status !== 'PUBLISHED' ||
            (await rosterState(tx)).status !== 'VERIFIED')
        ) {
          return;
        }
        const { affected } = await tx.update(
          ReminderSchedule,
          { formId, enabled: true, sendAt: LessThanOrEqual(new Date()) },
          { enabled: false },
        );
        if (affected && !cancelled) {
          await this.reminders.queue(tx, formId, 'SCHEDULED');
        }
      });
    }
  }

  /** 캠페인에서 한 명을 처리한다. 끝났거나 보류 중이면 false */
  private async step({ id: campaignId, formId, status }: ReminderCampaign) {
    const db = this.dataSource.manager;
    const recipient = await db.findOne(ReminderRecipient, {
      where: { campaignId, status: 'PENDING' },
      order: { attempts: 'ASC', studentId: 'ASC' },
    });
    if (!recipient) {
      await db.update(ReminderCampaign, campaignId, { status: 'COMPLETED' });
      return false;
    }
    const row = { campaignId, studentId: recipient.studentId };
    const next = await this.check(formId, recipient.studentId);
    if (!next) return false;
    if (status === 'QUEUED') {
      await db.update(ReminderCampaign, campaignId, { status: 'SENDING' });
    }
    if ('skip' in next) {
      await db.update(ReminderRecipient, row, {
        status: 'SKIPPED',
        reason: next.skip,
      });
      return true;
    }
    const { affected } = await db.update(
      ReminderRecipient,
      { ...row, status: 'PENDING' },
      { status: 'SENDING', sentAt: new Date() },
    );
    if (!affected) return true;
    const result = await this.discord.sendDm(next.discordId, next.message);
    if (typeof result === 'object') {
      // 한도는 봇 전체에 걸리므로 모두 쉬고, 다시 보내기 전에 제출 여부부터 다시 확인한다
      this.resumeAt = Date.now() + result.retryAfter * 1000;
      const attempts = recipient.attempts + 1;
      await db.update(
        ReminderRecipient,
        row,
        attempts < MAX_ATTEMPTS
          ? { status: 'PENDING', attempts, sentAt: null }
          : {
              status: 'FAILED',
              reason: 'RATE_LIMITED',
              attempts,
              sentAt: null,
            },
      );
      return true;
    }
    await db.update(
      ReminderRecipient,
      row,
      result === 'SENT'
        ? { status: 'SENT' }
        : {
            status: 'FAILED',
            reason: result,
            // 차단은 확실히 안 간 것이다. SEND_FAILED는 갔을 수도 있어 시각을 남긴다
            ...(result === 'DM_BLOCKED' && { sentAt: null }),
          },
    );
    await setTimeout(GAP_MS);
    return true;
  }

  /** 발송 직전에 다시 확인한다. 일시정지한 폼은 재개될 때까지 보류한다(null) */
  private check(formId: number, studentId: number) {
    return this.dataSource.transaction(async (tx) => {
      const form = await tx.findOneByOrFail(Form, { id: formId });
      const status = effectiveStatus(form, new Date());
      if (isClosed(status)) {
        return { skip: 'FORM_CLOSED' };
      }
      if (status !== 'PUBLISHED') return null;
      if (
        form.anonymity !== 'NAMED' ||
        !(await targetStudents(tx, formId)).some((s) => s.id === studentId)
      ) {
        return { skip: 'NOT_TARGET' };
      }
      if ((await submittedStudentIds(tx, formId)).includes(studentId)) {
        return { skip: 'SUBMITTED' };
      }
      const link = (await linkedStudents(tx)).get(studentId);
      if (!link) return { skip: 'UNLINKED' };
      if (!link.dmEnabled) return { skip: 'OPTED_OUT' };
      if ((await recentlySentStudentIds(tx, formId)).has(studentId)) {
        return { skip: RECENTLY_SENT };
      }
      const message = await this.reminders.message(tx, form);
      return { discordId: link.discordId, message };
    });
  }
}
