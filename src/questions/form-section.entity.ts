import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';

@Entity('form_sections')
@Index('idx_form_sections_form', ['formId', 'position'])
export class FormSection {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 5000, nullable: true })
  description: string | null;

  // 폼 안에서 0부터 이어지는 순서
  @Column({ type: 'int', unsigned: true })
  position: number;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_sections_form',
  })
  form: Form;
}
