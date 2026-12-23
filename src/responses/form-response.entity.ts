import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';
import { User } from '../users/user.entity.js';

export type Answer = {
  questionId: number;
  value: string | number | string[] | Record<string, string>;
};

@Entity('form_responses')
@Index('idx_form_responses_form', ['formId', 'version'])
export class FormResponse {
  // sha256(formId, userId, Idempotency-Key). 키를 저장하지 않아 id만으로는 누가 냈는지 알 수 없다
  @PrimaryColumn({ type: 'char', length: 64 })
  id: string;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  // 응답한 게시 버전 (form_versions)
  @Column({ type: 'int', unsigned: true })
  version: number;

  // 익명 비연결(UNLINKED) 폼은 null
  @Column({ type: 'int', unsigned: true, nullable: true })
  respondentId: number | null;

  @Column({ type: 'json' })
  answers: Answer[];

  // 같은 키로 다른 내용을 보내면 거절한다
  @Column({ type: 'char', length: 64 })
  requestHash: string;

  @Column({ type: 'datetime', precision: 3 })
  submittedAt: Date;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_responses_form',
  })
  form: Form;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'respondentId',
    foreignKeyConstraintName: 'fk_form_responses_respondent',
  })
  respondent: User | null;
}
