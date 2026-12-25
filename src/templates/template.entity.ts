import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Form } from '../forms/form.entity.js';
import type { VersionContent } from '../publishing/form-version.entity.js';
import { User } from '../users/user.entity.js';

// 복제·템플릿이 새 폼에 옮기는 것. 응답 기간·대상·공동작업자는 옮기지 않는다
export type TemplateContent = Omit<VersionContent, 'cover'> & {
  // 템플릿을 고친 적이 있으면 있다. 지운 id를 다시 쓰면 낡은 화면이 다른 섹션·질문을 건드린다
  nextIds?: { section: number; question: number };
  // 원본과 따로 두는 표지 사본. 저장소 키는 fileId로 만든다
  cover?: { fileId: string; name: string; size: number };
  settings: Pick<
    Form,
    | 'kind'
    | 'visibility'
    | 'anonymity'
    | 'resultVisibility'
    | 'allowEdit'
    | 'voteMode'
  >;
};

// 저장한 시점의 사본이라 원본 폼을 고치거나 지워도 남는다
@Entity('templates')
@Index('idx_templates_owner', ['ownerId'])
export class Template {
  @PrimaryGeneratedColumn({ type: 'int', unsigned: true })
  id: number;

  @Column({ type: 'int', unsigned: true })
  ownerId: number;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'json' })
  content: TemplateContent;

  // 편집할 때마다 1씩 오른다. ETag / If-Match로 동시 수정을 막는다
  @Column({ type: 'int', unsigned: true, default: 1 })
  revision: number;

  @CreateDateColumn()
  createdAt: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'ownerId',
    foreignKeyConstraintName: 'fk_templates_owner',
  })
  owner: User;
}
