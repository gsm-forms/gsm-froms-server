import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
} from 'typeorm';
import { User } from '../users/user.entity.js';

// dedupeKey: 같은 일을 두 번 처리해도 알림은 한 번만 남긴다. 앞부분이 userId라 목록 조회 인덱스도 겸한다
@Entity('notifications')
@Unique('uq_notifications_user_dedupe', ['userId', 'dedupeKey'])
export class Notification {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'int', unsigned: true })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'fk_notifications_user',
  })
  user: Relation<User>;

  @Column({ type: 'varchar', length: 40 })
  type: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'varchar', length: 1000 })
  body: string;

  // 프론트 안의 경로('/'로 시작). 프론트는 다른 값이면 무시한다
  @Column({ type: 'varchar', length: 500, nullable: true })
  link: string | null;

  @Column({ type: 'varchar', length: 100 })
  dedupeKey: string;

  @Column({ type: 'datetime', precision: 3, nullable: true })
  readAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
