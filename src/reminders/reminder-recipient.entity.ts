import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { ReminderCampaign } from './reminder-campaign.entity.js';

// PENDING(대기) → SENDING(Discord 호출 중) → SENT | FAILED. 429면 PENDING으로 되돌린다. 보내기 전에 빠지면 SKIPPED
export const RECIPIENT_STATUSES = [
  'PENDING',
  'SENDING',
  'SENT',
  'FAILED',
  'SKIPPED',
  'NOT_LINKED',
] as const;
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number];

// 캠페인의 학생별 결과. PENDING 행이 곧 보낼 outbox다
@Entity('reminder_recipients')
export class ReminderRecipient {
  @PrimaryColumn({ type: 'int', unsigned: true })
  campaignId: number;

  @PrimaryColumn({ type: 'int', unsigned: true })
  studentId: number;

  @ManyToOne(() => ReminderCampaign, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'campaignId',
    foreignKeyConstraintName: 'fk_reminder_recipients_campaign',
  })
  campaign: Relation<ReminderCampaign>;

  @Index('idx_reminder_recipients_student')
  @ManyToOne(() => RosterStudent, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'studentId',
    foreignKeyConstraintName: 'fk_reminder_recipients_student',
  })
  student: Relation<RosterStudent>;

  @Column({ type: 'varchar', length: 12 })
  status: RecipientStatus;

  @Column({ type: 'varchar', length: 20, nullable: true })
  reason: string | null;

  // Discord 호출 한도(429)에 걸린 횟수
  @Column({ type: 'tinyint', unsigned: true, default: 0 })
  attempts: number;

  // DM이 갔거나 갔을 수 있는 시각. 재발송 간격 판단에 쓴다
  @Column({ type: 'datetime', precision: 3, nullable: true })
  sentAt: Date | null;
}
