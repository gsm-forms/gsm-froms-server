import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { RosterSync } from './roster-sync.entity.js';
import { rosterStatus } from './roster.rules.js';

export const rosterUnverified = () =>
  new ConflictException({
    code: 'ROSTER_UNVERIFIED',
    message: '학생 명단 동기화를 확인 중이에요. 잠시 후 다시 시도해 주세요',
  });

/** 명단 상태와 마지막으로 성공한 동기화 시각 */
export async function rosterState(tx: EntityManager) {
  const latest = await tx.findOne(RosterSync, {
    where: {},
    order: { id: 'DESC' },
  });
  const lastOk = await tx.findOne(RosterSync, {
    where: { state: 'SUCCEEDED' },
    order: { id: 'DESC' },
  });
  return {
    status: rosterStatus(latest?.state, !!lastOk),
    syncedAt: lastOk?.finishedAt ?? null,
  };
}
