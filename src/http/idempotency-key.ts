import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';

/** Idempotency-Key 헤더의 UUID를 소문자로 돌려준다. 없거나 UUID가 아니면 400 */
export function requireIdempotencyKey(key: string | undefined): string {
  const parsed = z.uuid().safeParse(key);
  if (!parsed.success) {
    throw new BadRequestException('Idempotency-Key 헤더에 UUID가 필요합니다');
  }
  return parsed.data.toLowerCase();
}
