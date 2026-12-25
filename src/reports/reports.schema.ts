import { z } from 'zod';
import { pageQuery } from '../http/page.js';
import { REPORT_REASONS, REPORT_STATUSES } from './form-report.entity.js';
import { idParam } from '../http/id.js';

export const createReportSchema = z.strictObject({
  reason: z.enum(REPORT_REASONS),
  detail: z.string().trim().max(2000).optional(),
});
export type CreateReport = z.infer<typeof createReportSchema>;

export const listReportsSchema = z.object({
  status: z.enum(REPORT_STATUSES).optional(),
  ...pageQuery,
});
export type ListReports = z.infer<typeof listReportsSchema>;

export const reportIdSchema = idParam;

export const handleReportSchema = z.strictObject({
  action: z.enum(['SUSPEND_FORM', 'DISMISS']),
  note: z.string().trim().max(1000).optional(),
});
export type HandleReport = z.infer<typeof handleReportSchema>;
