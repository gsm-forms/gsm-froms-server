import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import { responseIdSchema } from '../results/results.schema.js';
import type { User } from '../users/user.entity.js';
import {
  optionIdSchema,
  type SetCapacity,
  setCapacitySchema,
} from './capacity.schema.js';
import { CapacityService } from './capacity.service.js';

@Controller('forms/:formId')
export class CapacityController {
  constructor(private readonly capacity: CapacityService) {}

  @Get('options/capacity')
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.capacity.list(user, formId);
  }

  @Put('options/:optionId/capacity')
  set(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('optionId', { schema: optionIdSchema }) optionId: string,
    @Body({ schema: setCapacitySchema }) body: SetCapacity,
  ) {
    return this.capacity.set(user, formId, optionId, body);
  }

  @Post('responses/:responseId/promote')
  @HttpCode(200)
  promote(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('responseId', { schema: responseIdSchema }) responseId: string,
  ) {
    return this.capacity.checkPromotion(user, formId, responseId);
  }
}
