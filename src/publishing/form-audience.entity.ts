import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { Form } from '../forms/form.entity.js';

export const AUDIENCE_TYPES = ['ALL', 'GRADE', 'CLASS', 'CUSTOM'] as const;

// 응답 대상 조건과 설정 시점의 대상 명단. 행이 없으면 응답 자격이 있는 모든 학생이 대상이다
@Entity('form_audiences')
export class FormAudience {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  @Column({ type: 'varchar', length: 10 })
  type: (typeof AUDIENCE_TYPES)[number];

  @Column({ type: 'json', nullable: true })
  grades: number[] | null;

  @Column({ type: 'json', nullable: true })
  classes: { grade: number; classNum: number }[] | null;

  // 대상 학생의 roster_students.id (CUSTOM이면 지정한 학생)
  @Column({ type: 'json' })
  studentIds: number[];

  @Column({ type: 'datetime', precision: 3 })
  snapshotAt: Date;

  @OneToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_form_audiences_form',
  })
  form: Form;
}
