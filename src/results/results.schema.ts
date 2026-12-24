import { z } from 'zod';
import { pageQuery } from '../http/page.js';
import { RECIPIENT_STATUSES } from '../reminders/reminder-recipient.entity.js';

const id = z.coerce.number().int().min(1).max(4294967295);

export const responseIdSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const listResponsesSchema = z.object({
  keyword: z.string().trim().max(100).optional(),
  // keyword를 이 질문의 답에서만 찾는다. keyword가 없으면 이 질문에 답한 응답만
  questionId: id.optional(),
  sort: z
    .enum(['submittedAt,asc', 'submittedAt,desc'])
    .default('submittedAt,desc'),
  // 답을 이 질문들만 담는다 (쉼표로 구분)
  columns: z
    .string()
    .transform((s) => s.split(',').map(Number))
    .pipe(z.array(z.number().int().min(1)).max(200))
    .optional(),
  ...pageQuery,
});
export type ListResponses = z.infer<typeof listResponsesSchema>;

export const nonSubmittersSchema = z.object({
  grade: z.coerce.number().int().min(1).max(3).optional(),
  classNum: z.coerce.number().int().min(1).max(20).optional(),
  dmStatus: z.enum(RECIPIENT_STATUSES).optional(),
  ...pageQuery,
});
export type NonSubmitters = z.infer<typeof nonSubmittersSchema>;
