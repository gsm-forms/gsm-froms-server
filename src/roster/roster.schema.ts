import { z } from 'zod';

// 광주소프트웨어마이스터고는 3개 학년, 학년마다 4개 반이다
export const gradeSchema = z.coerce.number().int().min(1).max(3);
export const classNumSchema = z.coerce.number().int().min(1).max(4);

export const searchStudentsSchema = z.object({
  keyword: z.string().trim().min(1).max(50).optional(),
  grade: gradeSchema.optional(),
  classNum: classNumSchema.optional(),
  size: z.coerce.number().int().min(1).max(50).default(20),
});
export type SearchStudents = z.infer<typeof searchStudentsSchema>;
