import { z } from 'zod';
import { RESULT_VISIBILITIES } from '../forms/form.entity.js';
import { pageQuery } from '../http/page.js';
import { RECIPIENT_STATUSES } from '../reminders/reminder-recipient.entity.js';
import { EXPORT_FORMATS } from './result-export.entity.js';
import { idParam, uint } from '../http/id.js';

const id = idParam;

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
  // 반으로 좁히면 누가 냈는지 드러나므로 실명 폼에서만 쓸 수 있다
  grade: z.coerce.number().int().min(1).max(3).optional(),
  classNum: z.coerce.number().int().min(1).max(20).optional(),
  // 생략하면 취소를 뺀 전부
  status: z.enum(['SUBMITTED', 'EDITED', 'CANCELED']).optional(),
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

export const resultVisibilitySchema = z
  .strictObject({
    visibility: z.enum(RESULT_VISIBILITIES),
    // 생략하면 그대로 두고, null이면 예약을 지운다
    publishAt: z.iso
      .datetime({ offset: true })
      .transform((v) => new Date(v))
      .nullable()
      .optional(),
  })
  .refine(
    (v) => v.visibility !== 'PRIVATE' || !v.publishAt,
    '비공개에는 publishAt을 쓰지 않습니다',
  );
export type ResultVisibility = z.infer<typeof resultVisibilitySchema>;

export const exportIdSchema = z.uuid();

export const createExportSchema = z.strictObject({
  format: z.enum(EXPORT_FORMATS),
  columns: z.array(z.number().int().min(1)).min(1).max(200).optional(),
  filter: z
    .strictObject({
      keyword: z.string().trim().max(100).optional(),
      questionId: uint.optional(),
    })
    .optional(),
});
export type CreateExport = z.infer<typeof createExportSchema>;
