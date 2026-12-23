import type { EntityManager } from 'typeorm';
import { LogicRule } from '../logic/logic-rule.entity.js';
import { FormSection } from '../questions/form-section.entity.js';
import { Question } from '../questions/question.entity.js';

/** 폼의 섹션·질문·분기를 화면 순서대로 읽는다. 편집 상세와 게시 버전이 함께 쓴다 */
export async function loadContent(tx: EntityManager, formId: number) {
  const sections = await tx.find(FormSection, {
    where: { formId },
    order: { position: 'ASC', id: 'ASC' },
  });
  // 섹션 순서 → 섹션 안 순서로 정렬해서 내려준다
  const questions = await tx
    .createQueryBuilder(Question, 'q')
    .innerJoin('q.section', 's')
    .where('q.formId = :formId', { formId })
    .orderBy('s.position', 'ASC')
    .addOrderBy('q.position', 'ASC')
    .addOrderBy('q.id', 'ASC')
    .getMany();
  const rules = await tx.find(LogicRule, {
    where: { formId },
    order: { position: 'ASC' },
  });
  return { sections, questions, rules };
}
