import type { LogicRule } from '../logic/logic-rule.entity.js';
import type { FormSection } from '../questions/form-section.entity.js';
import type { Question } from '../questions/question.entity.js';
import { toQuestion, toSection } from '../questions/questions.view.js';
import { toRule } from '../logic/logic.view.js';
import { toSettings } from '../publishing/publishing.view.js';
import type { Form } from './form.entity.js';
import type { FormRole } from './form-member.entity.js';

export const toCreated = ({ id, title, status, revision }: Form) => ({
  id,
  title,
  status,
  revision,
});

// 표지는 #22에서 채운다. 그 전까지는 빈 값으로 응답한다
export const toDetail = (
  form: Form,
  role: FormRole,
  sections: FormSection[],
  questions: Question[],
  rules: LogicRule[],
) => ({
  id: form.id,
  title: form.title,
  description: form.description,
  cover: null,
  sections: sections.map(toSection),
  questions: questions.map(toQuestion),
  logic: rules.map(toRule),
  settings: toSettings(form),
  status: form.status,
  role,
});

export const toSummary = (
  form: Form,
  role: FormRole,
  responseCount: number,
) => ({
  id: form.id,
  title: form.title,
  status: form.status,
  role,
  responseCount,
  openAt: form.openAt,
  closeAt: form.closeAt,
  updatedAt: form.updatedAt,
});
