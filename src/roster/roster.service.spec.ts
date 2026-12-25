import { RosterService } from './roster.service.js';

function setup(latest?: { id: number; state: string }) {
  const syncs = {
    findOne: vi.fn().mockResolvedValue(latest),
    save: vi.fn().mockResolvedValue({ id: 1, startedAt: new Date() }),
    update: vi.fn().mockResolvedValue({}),
    existsBy: vi.fn().mockResolvedValue(false),
  };
  const students = { manager: { transaction: vi.fn() } };
  const lock = { release: vi.fn().mockResolvedValue(undefined) };
  const config = {
    get: (key: string) =>
      key === 'OPERATOR_EMAILS' ? ['op@gsm.hs.kr'] : 'key',
  };
  const locks = { acquire: vi.fn().mockResolvedValue(lock) };
  const service = new RosterService(
    students as never,
    syncs as never,
    config as never,
    locks as never,
  );
  return { service, syncs, students, lock, locks };
}

describe('RosterService', () => {
  it('학생 0명 응답은 명단을 건드리지 않고 실패로 기록한다', async () => {
    const { service, syncs, students, lock } = setup();
    Object.assign(service, {
      client: {
        students: () => ({
          getStudents: () =>
            Promise.resolve({ data: { students: [], totalPages: 0 } }),
        }),
      },
    });
    await service.startSync({ email: 'op@gsm.hs.kr' } as never);
    await vi.waitFor(() => expect(lock.release).toHaveBeenCalled());
    expect(students.manager.transaction).not.toHaveBeenCalled();
    expect(syncs.update).toHaveBeenLastCalledWith(
      { id: 1, state: 'SYNCING' },
      expect.objectContaining({ state: 'FAILED' }),
    );
  });

  it('운영자 없이도 동기화하되, 최근에 성공했으면 건너뛴다', async () => {
    const { service, syncs } = setup();
    Object.assign(service, {
      client: {
        students: () => ({
          getStudents: () =>
            Promise.resolve({ data: { students: [], totalPages: 0 } }),
        }),
      },
    });
    syncs.existsBy.mockResolvedValueOnce(true);
    await service.autoSync();
    expect(syncs.save).not.toHaveBeenCalled();
    await service.autoSync();
    expect(syncs.save).toHaveBeenCalledOnce();
  });

  it('잠금이 풀린 SYNCING 행은 실패로 바꾸고, 잠겨 있으면 그대로 둔다', async () => {
    const { service, syncs, locks } = setup({ id: 7, state: 'SYNCING' });
    locks.acquire.mockResolvedValueOnce(null);
    await service.failInterrupted();
    expect(syncs.update).not.toHaveBeenCalled();
    await service.failInterrupted();
    expect(syncs.update).toHaveBeenCalledWith(
      { id: 7, state: 'SYNCING' },
      expect.objectContaining({ state: 'FAILED' }),
    );
  });
});
