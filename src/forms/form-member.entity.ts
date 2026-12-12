import {
  CreateDateColumn,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';
import { Form } from './form.entity.js';

export type FormRole = 'OWNER' | 'EDITOR' | 'RESULT_MANAGER' | 'VIEWER';

// 폼에 대한 사용자의 역할. 폼을 만들면 만든 사람이 OWNER로 들어가고, 공동작업자(#19)도 여기에 추가한다
@Entity('form_members')
@Index('idx_form_members_user', ['userId'])
export class FormMember {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  @PrimaryColumn({ type: 'int', unsigned: true })
  userId: number;

  @Column({ type: 'varchar', length: 20 })
  role: FormRole;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_members_form',
  })
  form: Form;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'fk_form_members_user',
  })
  user: User;
}
