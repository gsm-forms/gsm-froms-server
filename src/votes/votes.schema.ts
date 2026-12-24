import { z } from 'zod';

export const voteSchema = z.strictObject({
  optionIds: z.array(z.string().max(36)).min(1).max(100),
});
export type Vote = z.infer<typeof voteSchema>;
