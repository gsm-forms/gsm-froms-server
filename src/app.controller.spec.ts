import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { DataSource } from 'typeorm';
import { AppService } from './app.service.js';

describe('AppController', () => {
  let appController: AppController;
  const query = vi.fn();

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService, { provide: DataSource, useValue: { query } }],
    }).compile();

    appController = app.get<AppController>(AppController);
  });

  describe('health', () => {
    it('DB가 응답하면 ok', async () => {
      query.mockResolvedValue([{ 1: 1 }]);
      await expect(appController.health()).resolves.toEqual({ status: 'ok' });
    });

    it('DB가 응답하지 않으면 원인을 남기고 503', async () => {
      const cause = new Error('down');
      query.mockRejectedValue(cause);
      const log = vi.spyOn(Logger.prototype, 'error').mockReturnValue();
      await expect(appController.health()).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(log).toHaveBeenCalledWith(expect.any(String), cause);
      log.mockRestore();
    });
  });
});
