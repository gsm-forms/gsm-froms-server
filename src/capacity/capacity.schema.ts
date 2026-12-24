import { z } from 'zod';

export const optionIdSchema = z.uuid();

export const setCapacitySchema = z.strictObject({
  capacity: z.number().int().min(1).max(100000),
  waitlist: z.boolean().default(true),
});
export type SetCapacity = z.infer<typeof setCapacitySchema>;
