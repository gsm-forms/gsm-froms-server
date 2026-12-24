import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Form } from '../forms/form.entity.js';
import type { toRule } from '../logic/logic.view.js';
import type { toQuestion, toSection } from '../questions/questions.view.js';
import { User } from '../users/user.entity.js';

export type VersionContent = {
  title: string;
  description: string | null;
  // 표지가 있을 때만 담는다. 늘 담으면 표지 전에 게시한 폼이 재개할 때 새 버전이 된다
  cover?: { fileId: string; url: string };
  sections: ReturnType<typeof toSection>[];
  questions: ReturnType<typeof toQuestion>[];
  logic: ReturnType<typeof toRule>[];
};

// 게시한 시점의 폼 내용. 한 번 저장하면 고치지 않는다 (응답이 version으로 가리킨다)
@Entity('form_versions')
export class FormVersion {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  @PrimaryColumn({ type: 'int', unsigned: true })
  version: number;

  @Column({ type: 'json' })
  content: VersionContent;

  @Column({ type: 'int', unsigned: true, nullable: true })
  publishedById: number | null;

  @Column({ type: 'datetime', precision: 3 })
  publishedAt: Date;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_versions_form',
  })
  form: Form;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'publishedById',
    foreignKeyConstraintName: 'fk_form_versions_publisher',
  })
  publishedBy: User | null;
}
