import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import type { ApplicationReview } from '../applications/application-review.entity.js';
import { Form } from '../forms/form.entity.js';
import { User } from '../users/user.entity.js';

export type CanceledReview = Pick<
  ApplicationReview,
  'status' | 'reason' | 'reviewedById'
> & { reviewedAt: string };

// 취소한 응답. 같은 Idempotency-Key의 늦은 재시도가 취소한 제출을 되살리지 않게 하고,
// 신청 목록에 CANCELED로 남긴다 (답은 남기지 않는다)
@Entity('canceled_responses')
export class CanceledResponse {
  @PrimaryColumn({ type: 'char', length: 64 })
  id: string;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  @Column({ type: 'int', unsigned: true, nullable: true })
  respondentId: number | null;

  // 이 컬럼들이 생기기 전에 취소한 행은 null이라 목록에 없다
  @Column({ type: 'datetime', precision: 3, nullable: true })
  submittedAt: Date | null;

  // 취소할 때의 검토 결과(반려 사유 등). 검토한 적 없으면 null
  @Column({ type: 'json', nullable: true })
  review: CanceledReview | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'respondentId',
    foreignKeyConstraintName: 'fk_canceled_responses_respondent',
  })
  respondent: User | null;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_canceled_responses_form',
  })
  form: Form;
}
