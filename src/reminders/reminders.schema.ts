import { z } from 'zod';
import { pageQuery } from '../http/page.js';
import { RECIPIENT_STATUSES } from './reminder-recipient.entity.js';
import { idParam } from '../http/id.js';

export const campaignIdSchema = idParam;

export const sendSchema = z.strictObject({ confirm: z.literal(true) });

export const listCampaignsSchema = z.object(pageQuery);
export type ListCampaigns = z.infer<typeof listCampaignsSchema>;

export const listRecipientsSchema = z.object({
  status: z.enum(RECIPIENT_STATUSES).optional(),
  ...pageQuery,
});
export type ListRecipients = z.infer<typeof listRecipientsSchema>;

export const scheduleSchema = z
  .strictObject({
    enabled: z.boolean(),
    sendAt: z.iso
      .datetime({ offset: true })
      .transform((v) => new Date(v))
      .optional(),
  })
  .refine((v) => !v.enabled || v.sendAt, {
    path: ['sendAt'],
    message: '예약을 켜려면 sendAt이 필요합니다',
  });
export type Schedule = z.infer<typeof scheduleSchema>;
