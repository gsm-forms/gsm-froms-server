import { z } from 'zod';

export const searchStudentsSchema = z.object({
  keyword: z.string().trim().min(1).max(50).optional(),
  grade: z.coerce.number().int().min(1).max(3).optional(),
  classNum: z.coerce.number().int().min(1).max(4).optional(),
  size: z.coerce.number().int().min(1).max(50).default(20),
});
export type SearchStudents = z.infer<typeof searchStudentsSchema>;
