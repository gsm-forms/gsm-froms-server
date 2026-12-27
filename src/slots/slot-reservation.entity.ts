import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { FormSlot } from './form-slot.entity.js';

// PK가 1인 1예약을 보장한다. 제출을 취소하면 제출 기록과 함께 지워진다
@Entity('slot_reservations')
@Index('idx_slot_reservations_slot', ['slotId'])
export class SlotReservation {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  @PrimaryColumn({ type: 'int', unsigned: true })
  userId: number;

  @Column({ type: 'int', unsigned: true })
  slotId: number;

  @ManyToOne(() => FormSubmission, { onDelete: 'CASCADE' })
  @JoinColumn([
    {
      name: 'formId',
      referencedColumnName: 'formId',
      foreignKeyConstraintName: 'fk_slot_reservations_submission',
    },
    {
      name: 'userId',
      referencedColumnName: 'userId',
      foreignKeyConstraintName: 'fk_slot_reservations_submission',
    },
  ])
  submission: FormSubmission;

  // 폼을 지울 때 슬롯이 먼저 지워져도 막히지 않게 CASCADE로 둔다
  @ManyToOne(() => FormSlot, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'slotId',
    foreignKeyConstraintName: 'fk_slot_reservations_slot',
  })
  slot: FormSlot;
}
