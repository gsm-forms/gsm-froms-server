import { z } from 'zod';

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
