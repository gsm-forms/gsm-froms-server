import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const FORM_STATUSES = [
  'DRAFT',
  'SCHEDULED',
  'PUBLISHED',
  'PAUSED',
  'CLOSED',
  'ARCHIVED',
] as const;
export type FormStatus = (typeof FORM_STATUSES)[number];

@Entity('forms')
export class Form {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 5000, nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 20, default: 'DRAFT' })
  status: FormStatus;

  // 수정할 때마다 1씩 오른다. ETag / If-Match로 동시 수정을 막는 데 쓴다
  @Column({ type: 'int', unsigned: true, default: 1 })
  revision: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
