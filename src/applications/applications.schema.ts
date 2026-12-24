import { z } from 'zod';
import { pageQuery } from '../http/page.js';
import { APPLICATION_STATUSES } from './application-review.entity.js';

export const listApplicationsSchema = z.object({
  status: z.enum(APPLICATION_STATUSES).optional(),
  ...pageQuery,
});
export type ListApplications = z.infer<typeof listApplicationsSchema>;

export const reviewSchema = z.strictObject({
  decision: z.enum(['APPROVE', 'REJECT']),
  reason: z.string().trim().max(1000).nullish(),
});
export type Review = z.infer<typeof reviewSchema>;
