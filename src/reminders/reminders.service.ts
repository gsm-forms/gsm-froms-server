import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import { linkedStudents } from '../discord/linked-students.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { Page } from '../http/page.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import {
  effectiveStatus,
  formClosed,
  isClosed,
} from '../publishing/publishing.rules.js';
import { respondUrl } from '../publishing/publishing.view.js';
import { submittedStudentIds } from '../publishing/submitted-students.js';
import { targetStudents } from '../publishing/target-students.js';
import { rosterState, rosterUnverified } from '../roster/roster-state.js';
import type { User } from '../users/user.entity.js';
import { RECENTLY_SENT, recentlySentStudentIds } from './last-dm-status.js';
import {
  type CampaignType,
  ReminderCampaign,
} from './reminder-campaign.entity.js';
import {
  type RecipientStatus,
  ReminderRecipient,
} from './reminder-recipient.entity.js';
import { ReminderSchedule } from './reminder-schedule.entity.js';
import { reminderMessage, suggestedSendAt } from './reminders.rules.js';
import type {
  ListCampaigns,
  ListRecipients,
  Schedule,
} from './reminders.schema.js';
import { isDuplicateEntry } from '../config/db.js';

/** 지금 응답을 받는 폼인지 확인한다 */
function assertOpen(form: Form) {
  const status = effectiveStatus(form, new Date());
  if (isClosed(status)) throw formClosed();
  if (status !== 'PUBLISHED') {
    throw new ConflictException({
      code: 'FORM_NOT_PUBLISHED',
      message: '게시 중인 폼이 아닙니다',
    });
  }
}

@Injectable()
export class RemindersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async preview(user: User, formId: number) {
    await this.authorize(user, formId);
    return this.dataSource.transaction(async (tx) => {
      const form = await this.namedForm(tx, formId);
      assertOpen(form);
      const { targetCount, recipients } = await this.recipients(tx, formId);
      return {
        targetCount,
        submittedExcluded: targetCount - recipients.length,
        notLinked: recipients.filter((r) => r.status === 'NOT_LINKED').length,
        willSend: recipients.filter((r) => r.status === 'PENDING').length,
        messagePreview: await this.message(tx, form),
      };
    });
  }

  async send(user: User, formId: number, key: string) {
    await this.authorize(user, formId);
    const receipt = async () => {
      const tx = this.dataSource.manager;
      const found = await tx.findOneBy(ReminderCampaign, {
        formId,
        idempotencyKey: key,
      });
      if (!found) return null;
      // 재시도에도 처음과 같은 응답을 준다
      return {
        campaignId: found.id,
        status: 'QUEUED',
        willSend: found.willSend,
      };
    };
    const before = await receipt();
    if (before) return before;
    await this.dataSource
      .transaction(async (tx) => {
        assertOpen(await this.namedForm(tx, formId));
        await this.queue(tx, formId, 'MANUAL', key);
      })
      .catch((error: unknown) => {
        // 같은 키의 동시 요청이 먼저 저장했다
        if (!isDuplicateEntry(error)) throw error;
      });
    return (await receipt())!;
  }

  /** 지금의 미제출자로 캠페인을 만든다. 실제 발송은 ReminderSender가 한다 */
  async queue(
    tx: EntityManager,
    formId: number,
    type: CampaignType,
    idempotencyKey: string | null = null,
  ) {
    const { recipients } = await this.recipients(tx, formId);
    const { id } = await tx.save(ReminderCampaign, {
      formId,
      type,
      status: 'QUEUED' as const,
      willSend: recipients.filter((r) => r.status === 'PENDING').length,
      idempotencyKey,
      createdAt: new Date(),
    });
    if (!recipients.length) return;
    await tx.insert(
      ReminderRecipient,
      recipients.map((r) => ({ campaignId: id, ...r })),
    );
  }

  async list(user: User, formId: number, { page, size }: ListCampaigns) {
    await this.authorize(user, formId);
    return this.dataSource.transaction(async (tx) => {
      await this.namedForm(tx, formId);
      const [campaigns, totalCount] = await tx.findAndCount(ReminderCampaign, {
        where: { formId },
        order: { id: 'DESC' },
        skip: (page - 1) * size,
        take: size,
      });
      const counts = campaigns.length
        ? await tx
            .createQueryBuilder(ReminderRecipient, 'r')
            .select('r.campaignId', 'campaignId')
            .addSelect('r.status', 'status')
            .addSelect('COUNT(*)', 'count')
            .where('r.campaignId IN (:...ids)', {
              ids: campaigns.map((c) => c.id),
            })
            .groupBy('r.campaignId')
            .addGroupBy('r.status')
            .getRawMany<{
              campaignId: number;
              status: RecipientStatus;
              count: string;
            }>()
        : [];
      const rows = campaigns.map(({ id, type, status, createdAt }) => {
        const count = (wanted: RecipientStatus) =>
          Number(
            counts.find((c) => c.campaignId === id && c.status === wanted)
              ?.count ?? 0,
          );
        return {
          campaignId: id,
          type,
          status,
          createdAt,
          sent: count('SENT'),
          failed: count('FAILED'),
          skipped: count('SKIPPED'),
          notLinked: count('NOT_LINKED'),
        };
      });
      return new Page(rows, { page, size, totalCount });
    });
  }

  async detail(
    user: User,
    formId: number,
    campaignId: number,
    { status, page, size }: ListRecipients,
  ) {
    await this.authorize(user, formId);
    return this.dataSource.transaction(async (tx) => {
      await this.namedForm(tx, formId);
      if (!(await tx.existsBy(ReminderCampaign, { id: campaignId, formId }))) {
        throw new NotFoundException('발송 이력을 찾을 수 없습니다');
      }
      const [found, totalCount] = await tx.findAndCount(ReminderRecipient, {
        relations: { student: true },
        where: { campaignId, ...(status && { status }) },
        order: { studentId: 'ASC' },
        skip: (page - 1) * size,
        take: size,
      });
      const rows = found.map((r) => ({
        studentId: r.studentId,
        name: r.student.name,
        status: r.status,
        reason: r.reason,
      }));
      return new Page(rows, { page, size, totalCount });
    });
  }

  async schedule(user: User, formId: number) {
    await this.authorize(user, formId);
    return this.dataSource.transaction(async (tx) => {
      const form = await this.namedForm(tx, formId);
      const saved = await tx.findOneBy(ReminderSchedule, { formId });
      return {
        enabled: saved?.enabled ?? false,
        sendAt: saved?.sendAt ?? suggestedSendAt(form.closeAt),
      };
    });
  }

  async setSchedule(user: User, formId: number, { enabled, sendAt }: Schedule) {
    await this.authorize(user, formId);
    return this.dataSource.transaction(async (tx) => {
      const form = await this.namedForm(tx, formId);
      if (enabled) {
        const status = effectiveStatus(form, new Date());
        if (isClosed(status)) throw formClosed();
        if (sendAt! <= new Date()) {
          throw new BadRequestException('발송 시각은 지금보다 뒤여야 합니다');
        }
        if (form.closeAt && sendAt! >= form.closeAt) {
          throw new BadRequestException({
            code: 'SEND_AT_AFTER_CLOSE',
            message: '발송 시각은 마감보다 앞이어야 합니다',
          });
        }
      }
      await tx.upsert(
        ReminderSchedule,
        { formId, enabled, ...(sendAt && { sendAt }) },
        ['formId'],
      );
      const saved = await tx.findOneByOrFail(ReminderSchedule, { formId });
      return { enabled: saved.enabled, sendAt: saved.sendAt };
    });
  }

  async message(tx: EntityManager, form: Form) {
    const latest = await tx.findOne(FormVersion, {
      relations: { publishedBy: true },
      where: { formId: form.id },
      order: { version: 'DESC' },
    });
    return reminderMessage(
      latest?.content.title ?? form.title,
      latest?.publishedBy?.name ?? null,
      form.closeAt,
      respondUrl(this.config.get('FRONTEND_URL', { infer: true }), form.id),
    );
  }

  private authorize(user: User, formId: number) {
    return this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
  }

  /** 누가 안 냈는지 드러나므로 미제출자 목록처럼 실명 폼만 허용한다 */
  private async namedForm(tx: EntityManager, formId: number) {
    const form = await tx.findOneBy(Form, { id: formId });
    if (!form) throw formNotFound();
    if (form.anonymity !== 'NAMED') {
      throw new ForbiddenException({
        code: 'ANONYMOUS_FORM',
        message: '익명 폼은 미제출자에게 보낼 수 없습니다',
      });
    }
    return form;
  }

  /** 대상 중 아직 안 낸 학생과 보낼 수 있는지. 오래된 명단으로는 보내지 않는다 */
  private async recipients(tx: EntityManager, formId: number) {
    if ((await rosterState(tx)).status !== 'VERIFIED') {
      throw rosterUnverified();
    }
    const targets = await targetStudents(tx, formId);
    const submitted = new Set(await submittedStudentIds(tx, formId));
    const linked = await linkedStudents(tx);
    const recent = await recentlySentStudentIds(tx, formId);
    return {
      targetCount: targets.length,
      recipients: targets
        .filter((s) => !submitted.has(s.id))
        .map(({ id }) => {
          const link = linked.get(id);
          if (!link) return { studentId: id, status: 'NOT_LINKED' as const };
          const reason = !link.dmEnabled
            ? 'OPTED_OUT'
            : recent.has(id) && RECENTLY_SENT;
          return reason
            ? { studentId: id, status: 'SKIPPED' as const, reason }
            : { studentId: id, status: 'PENDING' as const };
        }),
    };
  }
}
