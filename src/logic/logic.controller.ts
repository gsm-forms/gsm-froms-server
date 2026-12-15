import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Param,
  Put,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { etag, parseIfMatch } from '../forms/etag.js';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import { LogicService } from './logic.service.js';
import { saveLogicSchema, type SaveLogic } from './logic.schema.js';

@Controller('forms/:formId/logic')
export class LogicController {
  constructor(private readonly logic: LogicService) {}

  @Put()
  @HttpCode(204)
  async save(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Headers('if-match') ifMatch: string | undefined,
    @Body({ schema: saveLogicSchema }) body: SaveLogic,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { revision } = await this.logic.save(
      user,
      formId,
      parseIfMatch(ifMatch),
      body,
    );
    res.setHeader('ETag', etag(revision));
  }
}
