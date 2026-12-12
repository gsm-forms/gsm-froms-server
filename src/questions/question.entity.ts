import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';
import { FormSection } from './form-section.entity.js';

export const QUESTION_TYPES = [
  'SHORT_TEXT',
  'LONG_TEXT',
  'SINGLE_CHOICE',
  'MULTI_CHOICE',
  'DROPDOWN',
  'NUMBER',
  'DATE',
  'TIME',
  'SCALE',
  'RANKING',
  'GRID',
  'FILE',
] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

// id는 서버가 만든다. 응답과 분기가 라벨이 아니라 이 id를 가리켜서, 라벨을 고쳐도 응답이 깨지지 않는다
export type Choice = { id: string; label: string };

@Entity('questions')
@Index('idx_questions_section', ['sectionId', 'position'])
@Index('idx_questions_form', ['formId'])
export class Question {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  @Column({ type: 'int', unsigned: true })
  sectionId: number;

  @Column({ type: 'varchar', length: 20 })
  type: QuestionType;

  @Column({ type: 'varchar', length: 500 })
  title: string;

  @Column({ type: 'varchar', length: 5000, nullable: true })
  description: string | null;

  @Column({ type: 'boolean', default: false })
  required: boolean;

  // 선택형의 선택지, GRID의 열
  @Column({ type: 'json', nullable: true })
  options: Choice[] | null;

  // GRID의 행
  @Column({ type: 'json', nullable: true })
  rows: Choice[] | null;

  @Column({ type: 'json', nullable: true })
  validation: Record<string, unknown> | null;

  // 섹션 안에서 0부터 이어지는 순서
  @Column({ type: 'int', unsigned: true })
  position: number;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'formId', foreignKeyConstraintName: 'fk_questions_form' })
  form: Form;

  @ManyToOne(() => FormSection, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'sectionId',
    foreignKeyConstraintName: 'fk_questions_section',
  })
  section: FormSection;
}
