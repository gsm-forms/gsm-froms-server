import type { EntityManager } from 'typeorm';
import {
  type RecipientStatus,
  ReminderRecipient,
} from './reminder-recipient.entity.js';

/** 이 폼에서 학생(roster id)별 가장 최근 DM 상태 */
export async function lastDmStatuses(
  tx: EntityManager,
  formId: number,
): Promise<Map<number, RecipientStatus>> {
  const rows = await tx.find(ReminderRecipient, {
    select: { campaignId: true, studentId: true, status: true },
    where: { campaign: { formId } },
    order: { campaignId: 'ASC' },
  });
  return new Map(rows.map((r) => [r.studentId, r.status]));
}
