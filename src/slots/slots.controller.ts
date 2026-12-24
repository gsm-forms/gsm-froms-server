import { CurrentUser } from '@nestjs/authentication';
import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import { type CreateSlot, createSlotSchema } from './slots.schema.js';
import { SlotsService } from './slots.service.js';

@Controller('forms/:formId/slots')
export class SlotsController {
  constructor(private readonly slots: SlotsService) {}

  @Get()
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.slots.list(user, formId);
  }

  @Post()
  create(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: createSlotSchema }) body: CreateSlot,
  ) {
    return this.slots.create(user, formId, body);
  }
}
