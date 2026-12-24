import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import { type Vote, voteSchema } from './votes.schema.js';
import { VotesService } from './votes.service.js';

@Controller('forms/:formId/votes')
export class VotesController {
  constructor(private readonly votes: VotesService) {}

  @Post()
  vote(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: voteSchema }) body: Vote,
  ) {
    return this.votes.vote(user, formId, body);
  }

  @Get('result')
  result(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.votes.result(user, formId);
  }
}
