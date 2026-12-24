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

// 제출 전 임시 저장. 제출하면 지우고, 14일이 지나면 없는 것으로 본다.
// 본인 답을 복원하려면 userId가 필요해 익명 비연결(UNLINKED) 폼도 남긴다. 대신 답을 암호화하고 결과 API에 싣지 않는다
@Entity('form_drafts')
@Index('idx_form_drafts_saved', ['savedAt'])
export class FormDraft {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  @PrimaryColumn({ type: 'int', unsigned: true })
  userId: number;

  // answers JSON을 encrypt()한 값
  @Column({ type: 'mediumtext' })
  answersEncrypted: string;

  // 처음 값은 무작위다. 지우고 새로 만들어도 오래된 탭의 버전과 겹치지 않게 한다
  @Column({ type: 'int', unsigned: true })
  draftVersion: number;

  @Column({ type: 'datetime', precision: 3 })
  savedAt: Date;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_drafts_form',
  })
  form: Form;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'fk_form_drafts_user',
  })
  user: User;
}
