import type { FormSection } from './form-section.entity.js';
import type { Question } from './question.entity.js';

export const toSection = (s: FormSection) => ({
  id: s.id,
  title: s.title,
  description: s.description,
  order: s.position,
});

export const toQuestion = (q: Question) => ({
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
