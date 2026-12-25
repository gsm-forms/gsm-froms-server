import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Page } from '../http/page.js';
import { NotificationSetting } from './notification-setting.entity.js';
import { Notification } from './notification.entity.js';
import type {
  ListNotifications,
  UpdateSettings,
} from './notifications.schema.js';
import { isDuplicateEntry } from '../config/db.js';

export type NewNotification = Pick<
  Notification,
  'userId' | 'type' | 'title' | 'body' | 'link' | 'dedupeKey'
>;

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
    @InjectRepository(NotificationSetting)
    private readonly settingRows: Repository<NotificationSetting>,
  ) {}

  /**
   * 알림함에 남긴다. 수신을 껐거나 같은 dedupeKey가 이미 있으면 아무것도 하지 않는다.
   * 본 작업이 저장된 뒤에 부르므로 실패해도 던지지 않고 기록만 한다
   */
  async notify(notification: NewNotification): Promise<void> {
    // shortcut: 실패한 알림은 다시 보내지 않는다. 유실이 문제되면 @nestjs/outbox로 옮긴다
    try {
      if (!(await this.settings(notification.userId)).inApp) return;
      await this.notifications.insert(notification);
    } catch (error) {
      if (isDuplicateEntry(error)) return;
      this.logger.error(`알림 저장 실패: ${notification.type}`, error);
    }
  }

  async list(userId: number, { unreadOnly, page, size }: ListNotifications) {
    const [rows, totalCount] = await this.notifications.findAndCount({
      where: { userId, ...(unreadOnly && { readAt: IsNull() }) },
      order: { id: 'DESC' },
      skip: (page - 1) * size,
      take: size,
    });
    const items = rows.map(
      ({ id, type, title, body, link, readAt, createdAt }) => ({
        id,
        type,
        title,
        body,
        link,
        read: readAt !== null,
        createdAt,
      }),
    );
    return new Page(items, { page, size, totalCount });
  }

  async markRead(userId: number, id: number): Promise<void> {
    // 남의 알림은 있는지도 알려주지 않는다
    if (!(await this.notifications.existsBy({ id, userId }))) {
      throw new NotFoundException('알림을 찾을 수 없습니다');
    }
    await this.notifications.update(
      { id, userId, readAt: IsNull() },
      { readAt: new Date() },
    );
  }

  async markAllRead(userId: number): Promise<void> {
    await this.notifications.update(
      { userId, readAt: IsNull() },
      { readAt: new Date() },
    );
  }

  async settings(userId: number) {
    const row = await this.settingRows.findOneBy({ userId });
    return {
      inApp: row?.inApp ?? true,
      discordDm: row?.discordDm ?? true,
    };
  }

  async updateSettings(userId: number, changes: UpdateSettings) {
    // 보낸 항목만 덮어써서 다른 항목의 동시 변경을 지우지 않는다
    await this.settingRows.upsert({ userId, ...changes }, ['userId']);
    return this.settings(userId);
  }
}
