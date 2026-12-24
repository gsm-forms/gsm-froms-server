import { z } from 'zod';
import { pageQuery } from '../http/page.js';

export const notificationIdSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(4294967295);

export const listNotificationsSchema = z.object({
  unreadOnly: z.stringbool().default(false),
  ...pageQuery,
});
export type ListNotifications = z.infer<typeof listNotificationsSchema>;

export const updateSettingsSchema = z
  .strictObject({
    inApp: z.boolean().optional(),
    discordDm: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, '수정할 값이 없습니다');
export type UpdateSettings = z.infer<typeof updateSettingsSchema>;
