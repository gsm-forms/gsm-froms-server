import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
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

export const FORM_KINDS = ['SURVEY', 'APPLICATION'] as const;
export const VISIBILITIES = ['LINK', 'LISTED'] as const;
// 뒤로 갈수록 더 익명이다
export const ANONYMITIES = ['NAMED', 'CREATOR_ANONYMOUS', 'UNLINKED'] as const;
export const RESULT_VISIBILITIES = [
  'PRIVATE',
  'AFTER_CLOSE',
  'PUBLIC',
] as const;

@Entity('forms')
@Index('idx_forms_status_open', ['status', 'openAt'])
export class Form {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 5000, nullable: true })
  description: string | null;

  // POST /forms/{formId}/cover로 올린 파일 (files)
  @Column({ type: 'char', length: 36, nullable: true })
  coverFileId: string | null;

  // 설문인지 신청인지. 만들 때 정하고 바꾸지 않는다
  @Column({ type: 'varchar', length: 20, default: 'SURVEY' })
  kind: (typeof FORM_KINDS)[number];

  @Column({ type: 'varchar', length: 20, default: 'DRAFT' })
  status: FormStatus;

  // 수정할 때마다 1씩 오른다. ETag / If-Match로 동시 수정을 막는 데 쓴다
  @Column({ type: 'int', unsigned: true, default: 1 })
  revision: number;

  // 마지막으로 revision을 올린 편집자. 예약 작업·신고 정지처럼 편집자가 아니면 null
  @Column({ type: 'int', unsigned: true, nullable: true })
  updatedById: number | null;

  @Column({ type: 'varchar', length: 10, default: 'LINK' })
  visibility: (typeof VISIBILITIES)[number];

  // 응답을 받는 기간. 예약 게시는 openAt에 게시되고, closeAt이 지나면 마감된다
  @Column({ type: 'datetime', precision: 3, nullable: true })
  openAt: Date | null;

  @Column({ type: 'datetime', precision: 3, nullable: true })
  closeAt: Date | null;

  // 실제로 마감한 시각. closeAt(예정)은 손으로 마감하면 다를 수 있다. 읽을 때는 closedTime()
  @Column({ type: 'datetime', precision: 3, nullable: true })
  closedAt: Date | null;

  @Column({ type: 'boolean', default: false })
  allowEdit: boolean;

  @Column({ type: 'datetime', precision: 3, nullable: true })
  editUntil: Date | null;

  @Column({ type: 'varchar', length: 20, default: 'NAMED' })
  anonymity: (typeof ANONYMITIES)[number];

  @Column({ type: 'varchar', length: 20, default: 'PRIVATE' })
  resultVisibility: (typeof RESULT_VISIBILITIES)[number];

  // 이 시각 전에는 공개 범위와 상관없이 결과를 공개하지 않는다
  @Column({ type: 'datetime', precision: 3, nullable: true })
  resultPublishAt: Date | null;

  // 투표 폼은 /votes로만 받는다. 처음 게시한 뒤에는 바꿀 수 없다
  @Column({ type: 'boolean', default: false })
  voteMode: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
