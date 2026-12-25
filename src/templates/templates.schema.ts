import { z } from 'zod';
import { description } from '../forms/forms.schema.js';
import { idParam } from '../http/id.js';

const title = z.string().trim().min(1).max(120);

export const templateIdSchema = idParam;

export const saveTemplateSchema = z.strictObject({ name: title });
export type SaveTemplate = z.infer<typeof saveTemplateSchema>;

export const updateTemplateSchema = z
  .strictObject({
    name: title.optional(),
    description: description.nullish(),
  })
  .refine((v) => Object.keys(v).length > 0, '수정할 값이 없습니다');
export type UpdateTemplate = z.infer<typeof updateTemplateSchema>;

export const fromTemplateSchema = z.strictObject({ title });
export type FromTemplate = z.infer<typeof fromTemplateSchema>;

// 보낼 값이 없으면 본문 없이 호출해도 된다
export const duplicateSchema = z
  .strictObject({ title: title.optional() })
  .default({});
export type Duplicate = z.infer<typeof duplicateSchema>;
