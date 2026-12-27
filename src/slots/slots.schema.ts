import { z } from 'zod';
import { idParam, uint } from '../http/id.js';

// DB가 초 단위(datetime)라 소수 초는 받지 않는다. 받으면 반올림돼 겹침 판정이 어긋난다
const date = z.iso
  .datetime({ offset: true })
  .transform((v) => new Date(v))
  .refine(
    (d) => d.getUTCMilliseconds() === 0,
    '초 단위까지만 지정할 수 있습니다',
  )
  // UTC로 바꾼 값이 MySQL datetime 범위를 벗어나면 저장이 실패한다
  .refine(
    (d) => d.getUTCFullYear() >= 1000 && d.getUTCFullYear() <= 9999,
    '지원하지 않는 날짜입니다',
  );

export const saveSlotSchema = z
  .strictObject({
    startAt: date,
    endAt: date,
    capacity: z.number().int().min(1).max(100000),
  })
  .refine((v) => v.startAt < v.endAt, {
    message: '종료 시각은 시작 시각보다 뒤여야 합니다',
    path: ['endAt'],
  });
export type SaveSlot = z.infer<typeof saveSlotSchema>;

export const slotIdSchema = idParam;

export const reserveSchema = z.strictObject({ slotId: uint });
export type Reserve = z.infer<typeof reserveSchema>;
