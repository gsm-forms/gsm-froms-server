import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import { Form } from '../forms/form.entity.js';
import type { User } from '../users/user.entity.js';
import { FormReport } from './form-report.entity.js';
import { ReportsService } from './reports.service.js';

const student = { id: 1, objectType: 'STUDENT', email: 's@x' } as User;
const operator = { id: 2, email: 'op@x' } as User;

function setup(status = 'PENDING') {
  const report = { id: 5, formId: 7, status };
  const tx = {
    findOne: vi.fn().mockResolvedValue({ id: 7 }),
    existsBy: vi.fn().mockResolvedValue(true),
    findOneBy: vi.fn().mockResolvedValue(report),
    save: vi.fn().mockResolvedValue({ id: 5 }),
    update: vi.fn(),
  };
  const service = new ReportsService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
      getRepository: () => ({ findOneBy: async () => report }),
    } as unknown as DataSource,
    { get: () => ['op@x'] } as unknown as ConfigService<Env, true>,
  );
  return { service, tx };
}

describe('ReportsService', () => {
  it('처리 전인 내 신고는 내용을 바꾼다', async () => {
    const { service, tx } = setup();
    await service.create(student, 7, { reason: 'SPAM' as never });
    expect(tx.save).toHaveBeenCalledWith(
      FormReport,
      expect.objectContaining({ id: 5, reporterId: 1, detail: null }),
    );
  });

  it('게시한 적 없는 폼은 404', async () => {
    const { service, tx } = setup();
    tx.existsBy.mockResolvedValue(false);
    await expect(service.create(student, 7, {} as never)).rejects.toMatchObject(
      { status: 404 },
    );
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('운영자가 아니면 목록도 처리도 못 한다', async () => {
    const { service, tx } = setup();
    await expect(service.list(student, {} as never)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      service.handle(student, 5, { action: 'DISMISS' }),
    ).rejects.toMatchObject({ status: 403 });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('정지하면 게시·예약한 폼을 일시정지한다', async () => {
    const { service, tx } = setup();
    await service.handle(operator, 5, { action: 'SUSPEND_FORM' });
    expect(tx.update).toHaveBeenCalledWith(
      Form,
      expect.objectContaining({ id: 7 }),
      expect.objectContaining({ status: 'PAUSED' }),
    );
  });

  it('정지 해제는 폼을 다시 열지 않는다', async () => {
    const { service, tx } = setup('SUSPENDED');
    await expect(
      service.handle(operator, 5, { action: 'DISMISS' }),
    ).resolves.toMatchObject({ status: 'DISMISSED' });
    expect(tx.update).toHaveBeenCalledOnce();
  });

  it('이미 처리한 신고는 409', async () => {
    const { service, tx } = setup('DISMISSED');
    await expect(
      service.handle(operator, 5, { action: 'SUSPEND_FORM' }),
    ).rejects.toMatchObject({ response: { code: 'ALREADY_HANDLED' } });
    expect(tx.update).not.toHaveBeenCalled();
  });
});
