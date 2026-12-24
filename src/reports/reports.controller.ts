import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type CreateReport,
  createReportSchema,
  type HandleReport,
  handleReportSchema,
  type ListReports,
  listReportsSchema,
  reportIdSchema,
} from './reports.schema.js';
import { ReportsService } from './reports.service.js';

@Controller()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post('forms/:formId/reports')
  create(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: createReportSchema }) body: CreateReport,
  ) {
    return this.reports.create(user, formId, body);
  }

  @Get('admin/reports')
  list(
    @CurrentUser() user: User,
    @Query({ schema: listReportsSchema }) query: ListReports,
  ) {
    return this.reports.list(user, query);
  }

  @Patch('admin/reports/:reportId')
  handle(
    @CurrentUser() user: User,
    @Param('reportId', { schema: reportIdSchema }) reportId: number,
    @Body({ schema: handleReportSchema }) body: HandleReport,
  ) {
    return this.reports.handle(user, reportId, body);
  }
}
