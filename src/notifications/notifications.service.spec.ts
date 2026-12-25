import { Logger } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { NotificationSetting } from './notification-setting.entity.js';
import type { Notification } from './notification.entity.js';
import { NotificationsService } from './notifications.service.js';

const notification = {
  userId: 1,
  type: 'TEST',
  title: '제목',
  body: '본문',
  link: null,
  dedupeKey: 'a',
};

describe('NotificationsService.notify', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['설정 조회', 'findOneBy', undefined, 1],
    ['저장', 'insert', undefined, 1],
    ['중복 저장', 'insert', 'ER_DUP_ENTRY', 0],
  ] as const)(
    '%s에 실패해도 던지지 않는다',
    async (_, failing, code, logged) => {
      const log = vi
        .spyOn(Logger.prototype, 'error')
        .mockImplementation(() => {});
      const repo = { findOneBy: vi.fn(), insert: vi.fn() };
      repo[failing].mockRejectedValue(Object.assign(new Error(), { code }));
      const service = new NotificationsService(
        repo as unknown as Repository<Notification>,
        repo as unknown as Repository<NotificationSetting>,
      );
      await expect(service.notify(notification)).resolves.toBeUndefined();
      expect(log).toHaveBeenCalledTimes(logged);
    },
  );
});
