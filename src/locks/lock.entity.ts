import { Column, Entity, PrimaryColumn } from 'typeorm';

// @nestjs/locks의 잠금. 키마다 한 행이고, fencing token이 계속 커지도록 풀어도 지우지 않는다
@Entity('locks')
export class LockRow {
  // 키의 SHA-256. 길이 제한 없이 대소문자·끝 공백까지 구분한다
  @PrimaryColumn({ type: 'char', length: 64 })
  keyHash: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  owner: string | null;

  @Column({ type: 'bigint', unsigned: true })
  fencingToken: string;

  // DB 시계의 UTC
  @Column({ type: 'datetime', precision: 3 })
  expiresAt: Date;
}
