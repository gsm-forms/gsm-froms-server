import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

export type SyncState = 'SYNCING' | 'SUCCEEDED' | 'FAILED';

@Entity('roster_syncs')
export class RosterSync {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'varchar', length: 10 })
  state: SyncState;

  @Column({ type: 'datetime', precision: 3 })
  startedAt: Date;

  @Column({ type: 'datetime', precision: 3, nullable: true })
  finishedAt: Date | null;
}
