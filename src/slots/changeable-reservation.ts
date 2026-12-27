import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { FormSlot } from './form-slot.entity.js';
import { SlotReservation } from './slot-reservation.entity.js';

export function assertNotStarted({ startAt }: FormSlot) {
  if (startAt <= new Date()) {
    throw new ConflictException({
      code: 'SLOT_STARTED',
      message: '이미 시작한 시간대는 예약하거나 바꿀 수 없습니다',
    });
  }
}

/** 내 예약. 시작한 시간대의 예약이면 변경·취소할 수 없어 409 */
export async function changeableReservation(
  tx: EntityManager,
  formId: number,
  userId: number,
) {
  const mine = await tx.findOne(SlotReservation, {
    where: { formId, userId },
    relations: { slot: true },
  });
  if (mine) assertNotStarted(mine.slot);
  return mine;
}
