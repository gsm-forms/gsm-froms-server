import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

// 진행 중인 DataGSM 로그인 (PKCE verifier, nonce, 복귀 경로). 10분 뒤 만료
@Entity('oidc_states')
export class OidcState {
  // 브라우저 쿠키에 있는 값의 SHA-256
  @PrimaryColumn({ type: 'varchar', length: 64 })
  state: string;

  @Column({ type: 'varchar', length: 50 })
  provider: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  nonce: string | null;

  @Column({ type: 'varchar', length: 128 })
  codeVerifier: string;

  @Column({ type: 'varchar', length: 2048, nullable: true })
  redirectTo: string | null;

  @Column({ type: 'json', nullable: true })
  link: { userId: string; sessionId: string } | null;

  @Column({ type: 'datetime', precision: 3 })
  createdAt: Date;

  @Index('idx_oidc_states_expires_at')
  @Column({ type: 'datetime', precision: 3 })
  expiresAt: Date;
}
