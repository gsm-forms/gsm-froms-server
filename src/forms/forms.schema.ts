import { z } from 'zod';
import { pageQuery } from '../http/page.js';
import { FORM_KINDS, FORM_STATUSES } from './form.entity.js';
import { idParam, uint } from '../http/id.js';

const title = z.string().trim().min(1).max(120);
export const description = z.string().max(5000);

export const formIdSchema = idParam;

// 지원하지 않는 키(coverFileId 등)를 조용히 버리지 않도록 모르는 키는 400
export const createFormSchema = z.strictObject({
  title,
  description: description.optional(),
  templateId: uint.optional(),
  // 생략하면 SURVEY, 템플릿으로 만들면 템플릿의 값
  kind: z.enum(FORM_KINDS).optional(),
});
export type CreateForm = z.infer<typeof createFormSchema>;

export const updateFormSchema = z
  .strictObject({
    title: title.optional(),
    description: description.nullish(),
    coverFileId: z.uuid().nullish(),
  })
  .refine((v) => Object.keys(v).length > 0, '수정할 값이 없습니다');
export type UpdateForm = z.infer<typeof updateFormSchema>;

export const listListedSchema = z.object(pageQuery);
export type ListListed = z.infer<typeof listListedSchema>;

export const listFormsSchema = z.object({
  scope: z.enum(['owned', 'shared', 'all']).default('all'),
  status: z.enum(FORM_STATUSES).optional(),
  keyword: z.string().trim().min(1).max(100).optional(),
  ...pageQuery,
});
export type ListForms = z.infer<typeof listFormsSchema>;
