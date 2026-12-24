import { CurrentUser } from '@nestjs/authentication';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import type { User } from '../users/user.entity.js';
import {
  type ListNotifications,
  listNotificationsSchema,
  notificationIdSchema,
  type UpdateSettings,
  updateSettingsSchema,
} from './notifications.schema.js';
import { NotificationsService } from './notifications.service.js';

@Controller()
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get('notifications')
  list(
    @CurrentUser() user: User,
    @Query({ schema: listNotificationsSchema }) query: ListNotifications,
  ) {
    return this.notifications.list(user.id, query);
  }

  @Patch('notifications/:notificationId/read')
  @HttpCode(204)
  async markRead(
    @CurrentUser() user: User,
    @Param('notificationId', { schema: notificationIdSchema }) id: number,
  ): Promise<void> {
    await this.notifications.markRead(user.id, id);
  }

  @Post('notifications/read-all')
  @HttpCode(204)
  async markAllRead(@CurrentUser() user: User): Promise<void> {
    await this.notifications.markAllRead(user.id);
  }

  @Get('users/me/notification-settings')
  settings(@CurrentUser() user: User) {
    return this.notifications.settings(user.id);
  }

  @Patch('users/me/notification-settings')
  updateSettings(
    @CurrentUser() user: User,
    @Body({ schema: updateSettingsSchema }) body: UpdateSettings,
  ) {
    return this.notifications.updateSettings(user.id, body);
  }
}
