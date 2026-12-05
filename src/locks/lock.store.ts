import {
  type LockAcquireResult,
  type LockStore,
  LocksStorage,
} from '@nestjs/locks';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'node:crypto';
import { Repository } from 'typeorm';
import { LockRow } from './lock.entity.js';

// 만료는 서버마다 다를 수 있는 앱 시계가 아니라 DB 시계로 잰다
const NOW = 'UTC_TIMESTAMP(3)';
const EXPIRES = `TIMESTAMPADD(MICROSECOND, :ttl * 1000, ${NOW})`;
const HELD = `keyHash = :keyHash AND owner = :owner AND expiresAt > ${NOW}`;
const FREE = `keyHash = :keyHash AND (owner IS NULL OR expiresAt <= ${NOW})`;

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

@Injectable()
export class TypeOrmLockStore implements LockStore {
  constructor(
    @InjectRepository(LockRow) private readonly locks: Repository<LockRow>,
    storage: LocksStorage,
  ) {
    storage.registerSource(this);
  }

  async acquire(
    key: string,
    owner: string,
    ttl: number,
  ): Promise<LockAcquireResult> {
    const keyHash = hash(key);
    await this.locks.query(
      `INSERT IGNORE INTO locks (keyHash, owner, fencingToken, expiresAt) VALUES (?, NULL, 0, ${NOW})`,
      [keyHash],
    );
    // 비었거나 만료된 잠금은 동시에 몇이 시도해도 이 UPDATE 하나만 가져간다
    const taken = await this.write(
      { owner, fencingToken: () => 'fencingToken + 1' },
      FREE,
      { keyHash, ttl },
    );
    if (!taken) return { acquired: false };
    // 그 사이 만료돼 남이 가져갔으면 남의 fencing token을 돌려주지 않는다
    const row = await this.locks.findOneBy({ keyHash, owner });
    return row
      ? { acquired: true, fencingToken: Number(row.fencingToken) }
      : { acquired: false };
  }

  renew(key: string, owner: string, ttl: number) {
    return this.write({}, HELD, { keyHash: hash(key), owner, ttl });
  }

  async release(key: string, owner: string) {
    const { affected } = await this.locks
      .createQueryBuilder()
      .update()
      .set({ owner: null })
      .where(HELD, { keyHash: hash(key), owner })
      .execute();
    return affected === 1;
  }

  private async write(
    values: { owner?: string; fencingToken?: () => string },
    where: string,
    params: { keyHash: string; owner?: string; ttl: number },
  ) {
    const { affected } = await this.locks
      .createQueryBuilder()
      .update()
      .set({ ...values, expiresAt: () => EXPIRES })
      .where(where, params)
      .execute();
    return affected === 1;
  }
}
