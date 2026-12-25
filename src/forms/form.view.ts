import { fileUrl } from '../files/file-url.js';
import type { LogicRule } from '../logic/logic-rule.entity.js';
import type { FormSection } from '../questions/form-section.entity.js';
import type { Question } from '../questions/question.entity.js';
import { toQuestion, toSection } from '../questions/questions.view.js';
import { toRule } from '../logic/logic.view.js';
import type { Form } from './form.entity.js';
import type { FormRole } from './form-member.entity.js';

type SettingsColumns = Pick<
  Form,
  | 'visibility'
  | 'openAt'
  | 'closeAt'
  | 'allowEdit'
  | 'editUntil'
  | 'anonymity'
  | 'voteMode'
  | 'resultVisibility'
  | 'resultPublishAt'
>;

export const toSettings = (f: SettingsColumns) => ({
  visibility: f.visibility,
  openAt: f.openAt,
  closeAt: f.closeAt,
  allowEdit: f.allowEdit,
  editUntil: f.editUntil,
  anonymity: f.anonymity,
  voteMode: f.voteMode,
  resultVisibility: f.resultVisibility,
  resultPublishAt: f.resultPublishAt,
});

export const toCreated = ({ id, title, kind, status, revision }: Form) => ({
  id,
  title,
  kind,
  status,
  revision,
});

export const toCover = ({ coverFileId }: Form) =>
  coverFileId ? { fileId: coverFileId, url: fileUrl(coverFileId) } : null;

export const toDetail = (
  form: Form,
  role: FormRole,
  sections: FormSection[],
  questions: Question[],
  rules: LogicRule[],
) => ({
  id: form.id,
  title: form.title,
  kind: form.kind,
  description: form.description,
  cover: toCover(form),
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
  kind: form.kind,
  status: form.status,
  role,
  responseCount,
  openAt: form.openAt,
  closeAt: form.closeAt,
  updatedAt: form.updatedAt,
});
