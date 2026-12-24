import { z } from 'zod';

const title = z.string().trim().min(1).max(120);

export const templateIdSchema = z.coerce.number().int().min(1).max(4294967295);

export const saveTemplateSchema = z.strictObject({ name: title });
export type SaveTemplate = z.infer<typeof saveTemplateSchema>;

export const fromTemplateSchema = z.strictObject({ title });
export type FromTemplate = z.infer<typeof fromTemplateSchema>;

// 보낼 값이 없으면 본문 없이 호출해도 된다
export const duplicateSchema = z
  .strictObject({ title: title.optional() })
  .default({});
export type Duplicate = z.infer<typeof duplicateSchema>;
