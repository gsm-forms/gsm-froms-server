import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';

// DataGSM은 계정·클라이언트당 유효한 refresh token이 하나라서 사용자당 한 행이다
@Entity('datagsm_tokens')
export class DataGsmToken {
  @PrimaryColumn({ type: 'int', unsigned: true })
  userId: number;

  @OneToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  // token-cipher.ts의 encrypt() 결과. 원문은 저장하지 않는다.
  @Column({ type: 'text' })
  refreshTokenEncrypted: string;

  @UpdateDateColumn()
  updatedAt: Date;
}
