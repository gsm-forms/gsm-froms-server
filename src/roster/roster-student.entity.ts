import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// DataGSM 학생 명단의 사본. 게시 대상(#14)이 id로 참조하므로 사라진 학생도 행은 지우지 않고 active만 끈다
@Entity('roster_students')
@Index('uq_roster_students_datagsm_id', ['datagsmId'], { unique: true })
@Index('idx_roster_students_grade_class', ['grade', 'classNum'])
export class RosterStudent {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  // DataGSM 학생 id. users.datagsmId(계정 id)와는 다른 값일 수 있다
  @Column({ type: 'bigint', unsigned: true })
  datagsmId: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'smallint', unsigned: true, nullable: true })
  studentNumber: number | null;

  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  grade: number | null;

  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  classNum: number | null;

  // 마지막 동기화에 재학생으로 나온 학생
  @Column({ type: 'boolean' })
  active: boolean;

  @Column({ type: 'datetime', precision: 3 })
  syncedAt: Date;
}
