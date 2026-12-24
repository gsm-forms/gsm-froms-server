import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

// DataGSM userinfo의 값. 문서: https://docs.datagsm.kr/oauth/http/userinfo
export type AccountStatus = 'PENDING' | 'ACTIVE';
export type ObjectType = 'STUDENT' | 'TEACHER';
export type StudentRole =
  | 'STUDENT_COUNCIL'
  | 'DORMITORY_MANAGER'
  | 'GENERAL_STUDENT'
  | 'GRADUATE'
  | 'WITHDRAWN';

// 응답 자격(eligible)은 status·objectType·studentRole로 계산한다
@Entity('users')
@Unique('uq_users_datagsm_id', ['datagsmId'])
export class User {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  // DataGSM 계정 id (Long). 정밀도를 잃지 않도록 문자열로 다룬다
  @Column({ type: 'bigint', unsigned: true })
  datagsmId: string;

  // DataGSM 학생 id. 명단(roster_students.datagsmId)과 잇는다. 교사는 없다
  @Column({ type: 'bigint', unsigned: true, nullable: true })
  datagsmStudentId: string | null;

  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'varchar', length: 20 })
  status: AccountStatus;

  @Column({ type: 'varchar', length: 20, nullable: true })
  objectType: ObjectType | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  name: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  studentRole: StudentRole | null;

  @Column({ type: 'smallint', unsigned: true, nullable: true })
  studentNumber: number | null;

  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  grade: number | null;

  @Column({ type: 'tinyint', unsigned: true, nullable: true })
  classNum: number | null;

  @Column({ type: 'datetime', precision: 3 })
  syncedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
