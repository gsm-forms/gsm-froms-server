import { LocksStorage } from '@nestjs/locks';
import { lockStoreContract } from '@nestjs/locks/testing';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { LockRow } from './../src/locks/lock.entity.js';
import { TypeOrmLockStore } from './../src/locks/lock.store.js';

describe('locks 저장소 계약 (e2e)', () => {
  let repo: Repository<LockRow>;
  let close: () => Promise<void>;

  beforeAll(async () => {
    const app = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    await app.init();
    repo = app.get(getRepositoryToken(LockRow));
    close = () => app.close();
  });

  afterAll(() => close());

  const storage = { registerSource: () => {} } as unknown as LocksStorage;
  const cases = lockStoreContract(
    async () => {
      await repo.clear();
      return new TypeOrmLockStore(repo, storage);
    },
    { concurrent: true },
  );
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => c.run());

  it('토큰을 읽기 전에 남이 가져간 잠금은 획득 실패', async () => {
    await repo.clear();
    const store = new TypeOrmLockStore(repo, storage);
    const original = repo.findOneBy.bind(repo);
    vi.spyOn(repo, 'findOneBy').mockImplementationOnce(async (where) => {
      await repo.updateAll({ owner: 'other' });
      return original(where);
    });
    expect(await store.acquire('k', 'me', 60_000)).toEqual({ acquired: false });
  });
});
