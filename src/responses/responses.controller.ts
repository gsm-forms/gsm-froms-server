import { CurrentUser } from '@nestjs/authentication';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
} from '@nestjs/common';
import { z } from 'zod';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import { type Submit, submitSchema } from './responses.schema.js';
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
