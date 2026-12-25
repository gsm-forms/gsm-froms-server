import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Form } from '../forms/form.entity.js';

export const LOGIC_OPERATORS = [
  'EQUALS',
  'NOT_EQUALS',
  'CONTAINS',
  'GT',
  'GTE',
  'LT',
  'LTE',
] as const;
export const LOGIC_ACTIONS = ['SHOW', 'GO_TO_SECTION', 'SUBMIT'] as const;
export type LogicAction = (typeof LOGIC_ACTIONS)[number];
export type LogicValue = string | number | string[];

// 폼을 지우면 FK cascade로 함께 지워진다.
// 질문·섹션 쪽은 FK를 걸지 않는다: targetId가 action에 따라 질문 또는 섹션이고, 삭제 전에 서비스가 409로 막는다
@Entity('logic_rules')
export class LogicRule {
  @PrimaryColumn({ type: 'int', unsigned: true })
  formId: number;

  // 클라이언트가 정하는 규칙 id (폼 안에서만 유일). 'r'과 'R'을 다른 id로 보도록 대소문자를 구분한다
  @PrimaryColumn({ type: 'varchar', length: 36, collation: 'utf8mb4_0900_bin' })
  id: string;

  @Column({ type: 'int', unsigned: true })
  sourceQuestionId: number;

  @Column({ type: 'varchar', length: 20 })
  operator: (typeof LOGIC_OPERATORS)[number];

  @Column({ type: 'json' })
  value: LogicValue;

  @Column({ type: 'varchar', length: 20 })
  action: LogicAction;

  // SHOW면 질문 id, GO_TO_SECTION이면 섹션 id, SUBMIT(바로 제출)이면 null
  @Column({ type: 'int', unsigned: true, nullable: true })
  targetId: number | null;

  @Column({ type: 'varchar', length: 3 })
  combine: 'AND' | 'OR';

  // 폼 안에서 보낸 순서
  @Column({ type: 'int', unsigned: true })
  position: number;

  @ManyToOne(() => Form, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'formId',
    foreignKeyConstraintName: 'fk_logic_rules_form',
  })
  form: Form;
}
