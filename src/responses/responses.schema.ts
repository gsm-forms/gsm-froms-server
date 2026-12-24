import { z } from 'zod';
import { pageQuery } from '../http/page.js';

const text = z.string().max(5000);
const id = z.string().max(36);

export const submitSchema = z.strictObject({
  version: z.number().int().min(1).max(4294967295),
  // 값의 형식은 질문 유형마다 다르다. 유형별 검사는 responses.rules.ts
  answers: z
    .array(
      z.strictObject({
        questionId: z.number().int().min(1).max(4294967295),
        value: z.union([
          text,
          z.number(),
          z.array(id).max(100),
          z.record(id, id),
        ]),
      }),
    )
    .max(200),
});
export type Submit = z.infer<typeof submitSchema>;

const { answers } = submitSchema.shape;

export const saveDraftSchema = z.strictObject({
  answers,
  // 처음 저장은 0, 이후에는 마지막으로 받은 draftVersion
  baseDraftVersion: z.number().int().min(0).max(4294967295),
});
export type SaveDraft = z.infer<typeof saveDraftSchema>;

export const editSchema = z.strictObject({ answers });
export type Edit = z.infer<typeof editSchema>;

export const myResponsesSchema = z.object(pageQuery);
export type MyResponses = z.infer<typeof myResponsesSchema>;
