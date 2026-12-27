import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { formIdSchema } from '../forms/forms.schema.js';
import type { User } from '../users/user.entity.js';
import {
  type Reserve,
  reserveSchema,
  type SaveSlot,
  saveSlotSchema,
  slotIdSchema,
} from './slots.schema.js';
import { SlotsService } from './slots.service.js';

@Controller('forms/:formId')
export class SlotsController {
  constructor(private readonly slots: SlotsService) {}

  @Get('slots')
  list(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.slots.list(user, formId);
  }

  @Post('slots')
  create(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: saveSlotSchema }) body: SaveSlot,
  ) {
    return this.slots.create(user, formId, body);
  }

  @Put('slots/:slotId')
  update(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('slotId', { schema: slotIdSchema }) slotId: number,
    @Body({ schema: saveSlotSchema }) body: SaveSlot,
  ) {
    return this.slots.update(user, formId, slotId, body);
  }

  @Delete('slots/:slotId')
  @HttpCode(204)
  remove(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Param('slotId', { schema: slotIdSchema }) slotId: number,
  ) {
    return this.slots.remove(user, formId, slotId);
  }

  @Get('reservations')
  reservations(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.slots.reservations(user, formId);
  }

  @Put('reservations/me')
  reserve(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
    @Body({ schema: reserveSchema }) { slotId }: Reserve,
  ) {
    return this.slots.reserve(user, formId, slotId);
  }

  @Delete('reservations/me')
  @HttpCode(204)
  cancelReservation(
    @CurrentUser() user: User,
    @Param('formId', { schema: formIdSchema }) formId: number,
  ) {
    return this.slots.cancelReservation(user, formId);
  }
}
