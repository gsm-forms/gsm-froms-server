import { BadRequestException, ConflictException } from '@nestjs/common';
import { In, type EntityManager, type FindOptionsWhere } from 'typeorm';
import { FormSection } from '../questions/form-section.entity.js';
import { type Choice, Question } from '../questions/question.entity.js';
import { LogicRule } from './logic-rule.entity.js';
import type { SaveLogic } from './logic.schema.js';

const bad = (code: string, message: string) =>
  new BadRequestException({ code, message });

/**
 * 규칙이 이 폼의 질문·섹션만 가리키고, 자기 참조나 순환이 없는지 확인한다.
 * `sectionIds`는 폼 순서대로, 질문은 어느 섹션에 있는지만 안다.
 * - SHOW: 질문 → 질문 간선에 순환이 없어야 한다
 * - GO_TO_SECTION: 뒤 섹션으로만 건너뛴다. 같은 섹션이면 자기 참조, 앞 섹션이면 순환(되돌아감)이다
 * - SUBMIT: 대상이 없어 조건 질문만 확인한다
 */
export function checkLogic(
  rules: SaveLogic['rules'],
  questions: { id: number; sectionId: number }[],
  sectionIds: number[],
  owner = '폼',
): void {
  const sectionOf = new Map(questions.map((q) => [q.id, q.sectionId]));
  const order = new Map(sectionIds.map((id, i) => [id, i]));
  if (new Set(rules.map((r) => r.id)).size !== rules.length) {
    throw bad('LOGIC_DUPLICATE_ID', '규칙 id가 겹칩니다');
  }
  const edges = new Map<number, number[]>();
  for (const r of rules) {
    const from = sectionOf.get(r.sourceQuestionId);
    const missing = bad(
      'LOGIC_TARGET_NOT_FOUND',
      `이 ${owner}에 없는 질문·섹션입니다`,
    );
    if (from === undefined) throw missing;
    if (r.action === 'SHOW') {
      if (!sectionOf.has(r.targetId!)) throw missing;
      if (r.targetId === r.sourceQuestionId) {
        throw bad(
          'LOGIC_SELF_REFERENCE',
          '질문이 자기 자신을 조건으로 쓸 수 없어요.',
        );
      }
      edges.set(r.sourceQuestionId, [
        ...(edges.get(r.sourceQuestionId) ?? []),
        r.targetId!,
      ]);
    } else if (r.action === 'GO_TO_SECTION') {
      const to = order.get(r.targetId!);
      if (to === undefined) throw missing;
      if (to === order.get(from)) {
        throw bad(
          'LOGIC_SELF_REFERENCE',
          '섹션이 자기 자신으로 이동할 수 없어요.',
        );
      }
      if (to < order.get(from)!) throw cycle();
    }
  }
  // 깊이 우선 탐색: 0 미방문, 1 탐색 중, 2 끝
  const state = new Map<number, 1 | 2>();
  const visit = (n: number): void => {
    if (state.get(n) === 2) return;
    if (state.get(n) === 1) throw cycle();
    state.set(n, 1);
    edges.get(n)?.forEach(visit);
    state.set(n, 2);
  };
  [...edges.keys()].forEach(visit);
}

const cycle = () =>
  bad('LOGIC_CYCLE', '분기 조건이 순환하고 있어 저장할 수 없어요.');

export const referencedByLogic = () =>
  new ConflictException({
    code: 'REFERENCED_BY_LOGIC',
    message:
      '분기 규칙에서 쓰고 있어 삭제할 수 없어요. 규칙을 먼저 고쳐 주세요',
  });

/** 분기가 가리키는 질문·섹션을 지우려 하면 409. 질문·섹션 삭제가 호출한다 */
export async function assertNotReferenced(
  tx: EntityManager,
  formId: number,
  questionIds: number[],
  sectionId?: number,
): Promise<void> {
  const where: FindOptionsWhere<LogicRule>[] = [];
  if (questionIds.length) {
    where.push(
      { formId, sourceQuestionId: In(questionIds) },
      { formId, action: 'SHOW', targetId: In(questionIds) },
    );
  }
  if (sectionId !== undefined) {
    where.push({ formId, action: 'GO_TO_SECTION', targetId: sectionId });
  }
  if (where.length && (await tx.existsBy(LogicRule, where))) {
    throw referencedByLogic();
  }
}

/** 질문을 고치며 규칙의 조건으로 쓰는 선택지를 지우면 409. 두면 그 조건은 다시 참이 될 수 없다 */
export function assertOptionsKept(
  rules: Pick<LogicRule, 'sourceQuestionId' | 'value'>[],
  before: Choice[] | null,
  q: Pick<Question, 'id' | 'options'>,
): void {
  const kept = new Set(q.options?.map((o) => o.id));
  const removed = new Set(
    before?.map((o) => o.id).filter((id) => !kept.has(id)),
  );
  const used = rules.some(
    (r) =>
      r.sourceQuestionId === q.id &&
      [r.value].flat().some((v) => removed.has(String(v))),
  );
  if (used) throw referencedByLogic();
}

/**
 * 규칙을 지금 폼의 질문·섹션 배치에 대어 검사한다. `rules`를 안 주면 저장된 규칙을 읽는다.
 * 규칙 저장, 그리고 섹션·질문 순서 변경 뒤에 부른다 (순서만 바뀌어도 앞 섹션으로 되돌아가는 분기가 생길 수 있다)
 */
export async function recheckLogic(
  tx: EntityManager,
  formId: number,
  rules?: Pick<LogicRule, keyof SaveLogic['rules'][number]>[],
): Promise<void> {
  rules ??= await tx.findBy(LogicRule, { formId });
  if (!rules.length) return;
  const [questions, sections] = await Promise.all([
    tx.findBy(Question, { formId }),
    tx.find(FormSection, {
      select: { id: true },
      where: { formId },
      order: { position: 'ASC', id: 'ASC' },
    }),
  ]);
  checkLogic(
    rules,
    questions,
    sections.map((s) => s.id),
  );
}
