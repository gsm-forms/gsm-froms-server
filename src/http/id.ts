import { z } from 'zod';

const MAX_ID = 4294967295; // MySQL int unsigned

/** JSON 본문의 id */
export const uint = z.number().int().min(1).max(MAX_ID);
/** 경로·쿼리의 id (문자열을 숫자로) */
export const idParam = z.coerce.number().int().min(1).max(MAX_ID);
