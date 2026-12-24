import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Page } from '../http/page.js';
import { NotificationSetting } from './notification-setting.entity.js';
import { Notification } from './notification.entity.js';
import type {
  ListNotifications,
  UpdateSettings,
} from './notifications.schema.js';

export type NewNotification = Pick<
  Notification,
  'userId' | 'type' | 'title' | 'body' | 'link' | 'dedupeKey'
>;

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly notifications: Repository<Notification>,
    @InjectRepository(NotificationSetting)
    private readonly settingRows: Repository<NotificationSetting>,
  ) {}

  /** 알림함에 남긴다. 수신을 껐거나 같은 dedupeKey가 이미 있으면 아무것도 하지 않는다 */
  async notify(notification: NewNotification): Promise<void> {
    if (!(await this.settings(notification.userId)).inApp) return;
    try {
      await this.notifications.insert(notification);
    } catch (error) {
      if ((error as { code?: string }).code !== 'ER_DUP_ENTRY') throw error;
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
