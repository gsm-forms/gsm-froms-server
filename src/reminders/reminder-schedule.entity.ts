import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';

@Entity('reminder_schedules')
export class ReminderSchedule {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  @OneToOne(() => Form, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_reminder_schedules_form',
  })
  form: Relation<Form>;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'datetime', precision: 3, nullable: true })
  sendAt: Date | null;
}
