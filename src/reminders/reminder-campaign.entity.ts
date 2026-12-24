import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';

export type CampaignType = 'MANUAL' | 'SCHEDULED';
export type CampaignStatus = 'QUEUED' | 'SENDING' | 'COMPLETED';

@Entity('reminder_campaigns')
@Unique('uq_reminder_campaigns_key', ['formId', 'idempotencyKey'])
export class ReminderCampaign {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  @ManyToOne(() => Form, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_reminder_campaigns_form',
  })
  form: Relation<Form>;

  @Column({ type: 'varchar', length: 10 })
  type: CampaignType;

  @Column({ type: 'varchar', length: 10 })
  status: CampaignStatus;

  // 만들 때 보내기로 한 수. 같은 키의 재시도에 처음과 같은 값을 준다
  @Column({ type: 'int', unsigned: true })
  willSend: number;

  // 수동 발송의 Idempotency-Key. 예약 발송은 null
  @Column({ type: 'char', length: 36, nullable: true })
  idempotencyKey: string | null;

  @Column({ type: 'datetime', precision: 3 })
  createdAt: Date;
}
