import type { FormSection } from './form-section.entity.js';
import type { Question } from './question.entity.js';

/** 어느 폼의 행인지는 뺀 내용. 폼에 속하지 않는 템플릿도 쓴다 */
export type SectionContent = Omit<FormSection, 'formId' | 'form'>;
export type QuestionContent = Omit<Question, 'formId' | 'form' | 'section'>;

export const toSection = (s: SectionContent) => ({
  id: s.id,
  title: s.title,
  description: s.description,
  order: s.position,
});

export const toQuestion = (q: QuestionContent) => ({
  id: q.id,
  sectionId: q.sectionId,
  type: q.type,
  title: q.title,
  description: q.description,
  required: q.required,
  options: q.options ?? [],
  rows: q.rows ?? [],
  validation: q.validation,
  order: q.position,
});
