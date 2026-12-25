import { z } from 'zod';
import { QUESTION_TYPES } from './question.entity.js';
import { idParam } from '../http/id.js';

const id = idParam;
export const sectionIdSchema = id;
export const questionIdSchema = id;

const order = z.number().int().min(0).max(1000);
const title = z.string().trim().min(1).max(120);
const description = z.string().max(5000);
const choices = z
  .array(
    z.strictObject({
      id: z.string().max(36).optional(),
      label: z.string().trim().min(1).max(200),
    }),
  )
  .max(100);

export const createSectionSchema = z.strictObject({
  title,
  description: description.optional(),
  order,
});
export type CreateSection = z.infer<typeof createSectionSchema>;

export const updateSectionSchema = z
  .strictObject({
    title: title.optional(),
    description: description.nullish(),
    order: order.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, '수정할 값이 없습니다');
export type UpdateSection = z.infer<typeof updateSectionSchema>;

const questionFields = {
  title: z.string().trim().min(1).max(500),
  description: description.nullish(),
  required: z.boolean(),
  options: choices.optional(),
  rows: choices.optional(),
  validation: z.record(z.string(), z.unknown()).nullish(),
};

// 유형별 options·validation 규칙은 questions.rules.ts에서 확인한다
export const createQuestionSchema = z.strictObject({
  ...questionFields,
  sectionId: id,
  type: z.enum(QUESTION_TYPES),
  required: questionFields.required.default(false),
  order,
});
export type CreateQuestion = z.infer<typeof createQuestionSchema>;

export const updateQuestionSchema = z
  .strictObject({
    type: z.enum(QUESTION_TYPES),
    ...questionFields,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, '수정할 값이 없습니다');
export type UpdateQuestion = z.infer<typeof updateQuestionSchema>;

export const reorderQuestionsSchema = z.strictObject({
  items: z
    .array(z.strictObject({ questionId: id, sectionId: id, order }))
    .min(1)
    .max(1000),
});
export type ReorderQuestions = z.infer<typeof reorderQuestionsSchema>;
