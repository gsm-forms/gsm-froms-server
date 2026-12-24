import { CurrentUser } from '@nestjs/authentication';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type Edit,
  editSchema,
  type MyResponses,
  myResponsesSchema,
  type SaveDraft,
  saveDraftSchema,
  type Submit,
  submitSchema,
} from './responses.schema.js';
import { ResponsesService } from './responses.service.js';

@Controller('forms/:formId')
export class ResponsesController {
  constructor(private readonly responses: ResponsesService) {}

  @Get('respond')
  respondForm(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.responses.respondForm(user, formId);
  }

  @Get('respond/draft')
  draft(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.responses.draft(user, formId);
  }

  @Put('respond/draft')
  saveDraft(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: saveDraftSchema }) body: SaveDraft,
  ) {
    return this.responses.saveDraft(user, formId, body);
  }

  // 결과 조회의 responses/:responseId보다 먼저 잡혀야 한다 (AppModule의 import 순서)
  @Get('responses/me')
  myResponse(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.responses.myResponse(user, formId);
  }

  @Put('responses/me')
  edit(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: editSchema }) body: Edit,
  ) {
    return this.responses.edit(user, formId, body);
  }

  @Delete('responses/me')
  @HttpCode(204)
  cancel(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.responses.cancel(user, formId);
  }

  @Post('responses')
  submit(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Headers('idempotency-key') key: string | undefined,
    @Body({ schema: submitSchema }) body: Submit,
  ) {
    // 추측할 수 없어야 응답 id가 안전해서 UUID만 받는다
    if (!z.uuid().safeParse(key).success) {
      throw new BadRequestException('Idempotency-Key 헤더에 UUID가 필요합니다');
    }
    return this.responses.submit(user, formId, key!, body);
  }
}

@Controller('responses')
export class MyResponsesController {
  constructor(private readonly responses: ResponsesService) {}

  @Get('me')
  list(
    @CurrentUser() user: User,
    @Query({ schema: myResponsesSchema }) query: MyResponses,
  ) {
    return this.responses.myResponses(user, query);
  }
}
