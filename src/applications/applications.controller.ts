import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import { responseIdSchema } from '../results/results.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type ListApplications,
  listApplicationsSchema,
  type Review,
  reviewSchema,
} from './applications.schema.js';
import { ApplicationsService } from './applications.service.js';

@Controller('forms/:formId/applications')
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Get()
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Query({ schema: listApplicationsSchema }) query: ListApplications,
  ) {
    return this.applications.list(user, formId, query);
  }

  @Post(':responseId/review')
  @HttpCode(200)
  review(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('responseId', { schema: responseIdSchema }) responseId: string,
    @Body({ schema: reviewSchema }) body: Review,
  ) {
    return this.applications.review(user, formId, responseId, body);
  }
}
