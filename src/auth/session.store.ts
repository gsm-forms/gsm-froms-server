import {
  AuthenticationStorage,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import { Session } from './session.entity.js';

const toRecord = (row: Session): SessionRecord => ({
  id: row.tokenHash,
  userId: String(row.userId),
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
  lastActiveAt: row.createdAt, // 유휴 만료를 쓰지 않아 저장하지 않는다
});

@Injectable()
export class TypeOrmSessionStore implements SessionStore {
  constructor(
    @InjectRepository(Session) private readonly sessions: Repository<Session>,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string) {
    const row = await this.sessions.findOneBy({ tokenHash: id });
    return row ? toRecord(row) : undefined;
  }

  async createSession(record: SessionRecord) {
    await this.sessions.delete({ expiresAt: LessThanOrEqual(new Date()) });
    await this.sessions.insert({
      tokenHash: record.id,
      userId: Number(record.userId),
      createdAt: record.createdAt,
      expiresAt: record.expiresAt,
    });
  }

  // idleTtl: 0이라 유휴 만료가 없어 활동 시각을 기록하지 않는다
  async touchSession() {}

  async deleteSession(id: string) {
    const { affected } = await this.sessions.delete({ tokenHash: id });
    return affected === 1;
  }

  async listUserSessions(userId: string) {
    const rows = await this.sessions.findBy({ userId: Number(userId) });
    return rows.map(toRecord);
  }

  async deleteUserSessions(userId: string) {
    await this.sessions.delete({ userId: Number(userId) });
  }
}
