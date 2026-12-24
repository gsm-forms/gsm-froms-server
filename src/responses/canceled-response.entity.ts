import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Form } from '../forms/form.entity.js';

// 취소한 응답의 id. 같은 Idempotency-Key의 늦은 재시도가 취소한 제출을 되살리지 않게 한다
@Entity('canceled_responses')
export class CanceledResponse {
  @PrimaryColumn({ type: 'char', length: 64 })
  id: string;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_canceled_responses_form',
  })
  form: Form;
}
