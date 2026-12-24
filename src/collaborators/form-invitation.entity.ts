import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { Form } from '../forms/form.entity.js';
import type { FormRole } from '../forms/form-member.entity.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { User } from '../users/user.entity.js';

export const COLLABORATOR_ROLES = [
  'EDITOR',
  'RESULT_MANAGER',
  'VIEWER',
] as const satisfies FormRole[];
export type CollaboratorRole = (typeof COLLABORATOR_ROLES)[number];
export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED';

// 공동작업자 초대. 수락해야 form_members에 들어가 권한이 생긴다.
// 거절·회수한 행도 남기고(회수한 초대의 수락은 410), 다시 초대하면 그 행을 되살린다
@Entity('form_invitations')
@Unique('uq_form_invitations_form_student', ['formId', 'studentId'])
@Index('idx_form_invitations_student', ['studentId', 'status'])
export class FormInvitation {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  // roster_students.id. 아직 로그인한 적 없는 학생도 초대할 수 있다
  @Column({ type: 'int', unsigned: true })
  studentId: number;

  // 수락한 계정. 학번이 바뀌어도 회수·역할 변경이 이 계정에 적용된다
  @Column({ type: 'int', unsigned: true, nullable: true })
  userId: number | null;

  @Column({ type: 'varchar', length: 20 })
  role: CollaboratorRole;

  @Column({ type: 'varchar', length: 10 })
  status: InvitationStatus;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_invitations_form',
  })
  form: Relation<Form>;

  @ManyToOne(() => RosterStudent)
  @JoinColumn({
    name: 'studentId',
    foreignKeyConstraintName: 'fk_form_invitations_student',
  })
  student: Relation<RosterStudent>;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'fk_form_invitations_user',
  })
  user: Relation<User> | null;
}
