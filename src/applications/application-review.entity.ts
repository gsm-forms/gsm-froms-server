import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { FormResponse } from '../responses/form-response.entity.js';
import { User } from '../users/user.entity.js';

// 저장하는 값은 APPROVED·REJECTED뿐이다. 행이 없는 응답은 PENDING_REVIEW이거나 정원 대기(WAITLISTED),
// 취소한 신청(CANCELED)은 canceled_responses에 있다
export const APPLICATION_STATUSES = [
  'PENDING_REVIEW',
  'APPROVED',
  'REJECTED',
  'WAITLISTED',
  'CANCELED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

@Entity('application_reviews')
export class ApplicationReview {
  @PrimaryColumn({ type: 'char', length: 64 })
  responseId: string;

  @Column({ type: 'varchar', length: 20 })
  status: ApplicationStatus;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  reason: string | null;

  @Column({ type: 'int', unsigned: true, nullable: true })
  reviewedById: number | null;

  @Column({ type: 'datetime', precision: 3 })
  reviewedAt: Date;

  @ManyToOne(() => FormResponse, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'responseId',
    foreignKeyConstraintName: 'fk_application_reviews_response',
  })
  response: FormResponse;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'reviewedById',
    foreignKeyConstraintName: 'fk_application_reviews_reviewer',
  })
  reviewedBy: User | null;
}
