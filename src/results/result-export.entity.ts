import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { Cell } from './export.rules.js';

export const EXPORT_FORMATS = ['CSV', 'XLSX'] as const;

// 누가 무엇을 내보냈는지 남기는 감사 로그이기도 하다. 행을 지우지 않고, 폼·계정이 지워져도 남도록 FK를 두지 않는다
@Entity('result_exports')
export class ResultExport {
  @PrimaryColumn({ type: 'char', length: 36 })
  id: string;

  @Column({ type: 'int', unsigned: true })
  formId: number;

  @Column({ type: 'int', unsigned: true })
  userId: number;

  @Column({ type: 'varchar', length: 4 })
  format: (typeof EXPORT_FORMATS)[number];

  @Column({ type: 'json', nullable: true })
  columns: number[] | null;

  @Column({ type: 'json', nullable: true })
  filter: { keyword?: string; questionId?: number } | null;

  // 요청할 때 실명 폼이었는지. 그 뒤 익명으로 바뀌면 내려받지 못한다
  @Column({ type: 'boolean' })
  named: boolean;

  @Column({ type: 'datetime', precision: 3 })
  createdAt: Date;

  @Column({ type: 'datetime', precision: 3 })
  expiresAt: Date;

  // 요청한 시점의 표. 개인정보라 만료되면 비운다
  // 크기 때문에 내려받을 때만 읽는다
  @Column({ type: 'json', nullable: true, select: false })
  snapshot: Cell[][] | null;

  // 마지막으로 내려받은 시각
  @Column({ type: 'datetime', precision: 3, nullable: true })
  downloadedAt: Date | null;
}
