import { CurrentUser } from '@nestjs/authentication';
import { Controller, Get, Param, Query } from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type ListResponses,
  listResponsesSchema,
  type NonSubmitters,
  nonSubmittersSchema,
  responseIdSchema,
} from './results.schema.js';
import { ResultsService } from './results.service.js';

@Controller('forms/:formId')
export class ResultsController {
  constructor(private readonly results: ResultsService) {}

  @Get('responses')
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Query({ schema: listResponsesSchema }) query: ListResponses,
  ) {
    return this.results.list(user, formId, query);
  }

  @Get('responses/:responseId')
  detail(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('responseId', { schema: responseIdSchema }) responseId: string,
  ) {
    return this.results.detail(user, formId, responseId);
  }

  @Get('statistics')
  statistics(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.results.statistics(user, formId);
  }

  @Get('submission-status')
  submissionStatus(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.results.submissionStatus(user, formId);
  }

  @Get('non-submitters')
  nonSubmitters(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Query({ schema: nonSubmittersSchema }) query: NonSubmitters,
  ) {
    return this.results.nonSubmitters(user, formId, query);
  }
}
