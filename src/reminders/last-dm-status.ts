import { type EntityManager, IsNull, MoreThan, Not, Or } from 'typeorm';
import {
  type RecipientStatus,
  ReminderRecipient,
} from './reminder-recipient.entity.js';

// 같은 폼의 DM을 같은 학생에게 다시 보내기까지의 최소 간격
const RESEND_INTERVAL_MS = 3_600_000;
export const RECENTLY_SENT = 'RECENTLY_SENT';

/** 이 폼의 DM을 최근에 받아 지금은 다시 보내지 않을 학생(roster id) */
export async function recentlySentStudentIds(
  tx: EntityManager,
  formId: number,
): Promise<Set<number>> {
  const rows = await tx.find(ReminderRecipient, {
    select: { campaignId: true, studentId: true },
    where: {
      campaign: { formId },
      sentAt: MoreThan(new Date(Date.now() - RESEND_INTERVAL_MS)),
    },
  });
  return new Set(rows.map((r) => r.studentId));
}

/** 이 폼에서 학생(roster id)별 가장 최근 DM 상태 */
export async function lastDmStatuses(
  tx: EntityManager,
  formId: number,
): Promise<Map<number, RecipientStatus>> {
  const rows = await tx.find(ReminderRecipient, {
    select: { campaignId: true, studentId: true, status: true },
    // 간격 제한으로 건너뛴 행이 직전 발송 결과를 가리지 않게 뺀다
    where: {
      campaign: { formId },
      reason: Or(IsNull(), Not(RECENTLY_SENT)),
    },
    order: { campaignId: 'ASC' },
  });
  return new Map(rows.map((r) => [r.studentId, r.status]));
}
