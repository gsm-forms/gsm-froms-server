import type { Form } from './form.entity.js';
import type { FormRole } from './form-member.entity.js';

export const toCreated = ({ id, title, status, revision }: Form) => ({
  id,
  title,
  status,
  revision,
});

// 섹션·질문·분기·설정·표지는 #11, #12, #14, #22에서 채운다. 그 전까지는 빈 값으로 응답한다
export const toDetail = (form: Form, role: FormRole) => ({
  id: form.id,
  title: form.title,
  description: form.description,
  cover: null,
  sections: [],
  questions: [],
  logic: [],
  settings: {},
  status: form.status,
  role,
});

// 응답 수는 #15, 기간은 #14 전까지 0·null
export const toSummary = (form: Form, role: FormRole) => ({
  id: form.id,
  title: form.title,
  status: form.status,
  role,
  responseCount: 0,
  openAt: null,
  closeAt: null,
  updatedAt: form.updatedAt,
});
