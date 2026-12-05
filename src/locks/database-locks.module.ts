import { Module } from '@nestjs/common';
import { LocksModule } from '@nestjs/locks';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LockRow } from './lock.entity.js';
import { TypeOrmLockStore } from './lock.store.js';

// LocksModule은 전역이라 어느 모듈에서든 Locks를 주입받는다. 잠금은 모든 인스턴스가 DB로 공유한다
@Module({
  imports: [LocksModule.forRoot(), TypeOrmModule.forFeature([LockRow])],
  providers: [TypeOrmLockStore],
})
export class DatabaseLocksModule {}
