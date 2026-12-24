import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import { requireIdempotencyKey } from '../http/idempotency-key.js';
import type { User } from '../users/user.entity.js';
import {
  campaignIdSchema,
  type ListCampaigns,
  listCampaignsSchema,
  type ListRecipients,
  listRecipientsSchema,
  type Schedule,
  scheduleSchema,
  sendSchema,
} from './reminders.schema.js';
import { RemindersService } from './reminders.service.js';

@Controller('forms/:formId')
export class RemindersController {
  constructor(private readonly reminders: RemindersService) {}

  @Get('reminders/preview')
  preview(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.reminders.preview(user, formId);
  }

  @Post('reminders')
  @HttpCode(202)
  send(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Headers('idempotency-key') key: string | undefined,
    @Body({ schema: sendSchema }) _body: unknown,
  ) {
    return this.reminders.send(user, formId, requireIdempotencyKey(key));
  }

  @Get('reminders')
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Query({ schema: listCampaignsSchema }) query: ListCampaigns,
  ) {
    return this.reminders.list(user, formId, query);
  }

  @Get('reminders/:campaignId')
  detail(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('campaignId', { schema: campaignIdSchema }) campaignId: number,
    @Query({ schema: listRecipientsSchema }) query: ListRecipients,
  ) {
    return this.reminders.detail(user, formId, campaignId, query);
  }

  @Get('reminder-schedule')
  schedule(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.reminders.schedule(user, formId);
  }

  @Put('reminder-schedule')
  setSchedule(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: scheduleSchema }) body: Schedule,
  ) {
    return this.reminders.setSchedule(user, formId, body);
  }
}
