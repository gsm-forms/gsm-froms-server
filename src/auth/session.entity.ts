import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  type Relation,
} from 'typeorm';
import { User } from '../users/user.entity.js';

@Entity('sessions')
export class Session {
  // 쿠키에 담는 세션 토큰의 SHA-256. 원문은 저장하지 않는다.
  @PrimaryColumn({ type: 'char', length: 64 })
  tokenHash: string;

  @Column({ type: 'int', unsigned: true })
  userId: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Index('idx_sessions_expires_at')
  @Column({ type: 'datetime', precision: 3 })
  expiresAt: Date;

  @CreateDateColumn()
  createdAt: Date;
}
