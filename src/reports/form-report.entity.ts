import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';
import { User } from '../users/user.entity.js';

export const REPORT_REASONS = [
  'IMPERSONATION',
  'ABUSE',
  'PRIVACY',
  'OTHER',
] as const;
// SUSPENDED인 신고가 하나라도 있으면 그 폼은 다시 게시할 수 없다. 기각(DISMISSED)하면 풀린다
export const REPORT_STATUSES = ['PENDING', 'SUSPENDED', 'DISMISSED'] as const;

@Entity('form_reports')
@Index('idx_form_reports_status', ['status'])
export class FormReport {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  @Column({ type: 'int', unsigned: true, nullable: true })
  reporterId: number | null;

  @Column({ type: 'varchar', length: 20 })
  reason: (typeof REPORT_REASONS)[number];

  @Column({ type: 'varchar', length: 2000, nullable: true })
  detail: string | null;

  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status: (typeof REPORT_STATUSES)[number];

  @Column({ type: 'varchar', length: 1000, nullable: true })
  note: string | null;

  @Column({ type: 'int', unsigned: true, nullable: true })
  handledById: number | null;

  @Column({ type: 'datetime', precision: 3, nullable: true })
  handledAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_reports_form',
  })
  form: Form;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'reporterId',
    foreignKeyConstraintName: 'fk_form_reports_reporter',
  })
  reporter: User | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'handledById',
    foreignKeyConstraintName: 'fk_form_reports_handler',
  })
  handledBy: User | null;
}
