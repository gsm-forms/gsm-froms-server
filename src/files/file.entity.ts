import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { User } from '../users/user.entity.js';

// 표지는 questionId가 null, 응답 파일은 제출하면 responseId가 채워진다
@Entity('files')
@Index('idx_files_form', ['formId', 'questionId', 'uploaderId'])
export class StoredFile {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  // 폼이 삭제되면 null이 되고, 정리 작업이 저장소의 파일까지 지운다
  @Column({ type: 'int', unsigned: true, nullable: true })
  formId: number | null;

  @Column({ type: 'int', unsigned: true, nullable: true })
  questionId: number | null;

  // 익명 비연결(UNLINKED) 폼은 제출하면서 null로 지운다
  @Column({ type: 'int', unsigned: true, nullable: true })
  uploaderId: number | null;

  @Column({ type: 'char', length: 64, nullable: true })
  responseId: string | null;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'int', unsigned: true })
  size: number;

  @Column({ type: 'datetime', precision: 3 })
  createdAt: Date;

  @ManyToOne(() => Form, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'formId', foreignKeyConstraintName: 'fk_files_form' })
  form: Form | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'uploaderId',
    foreignKeyConstraintName: 'fk_files_uploader',
  })
  uploader: User | null;

  @ManyToOne(() => FormResponse, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'responseId',
    foreignKeyConstraintName: 'fk_files_response',
  })
  response: FormResponse | null;
}
