import { z } from 'zod';

/** 페이지네이션 목록. 컨트롤러가 이걸 반환하면 인터셉터가 items는 data, meta는 meta로 담는다 */
export class Page<T> {
  constructor(
    readonly items: T[],
    readonly meta: { page: number; size: number; totalCount: number },
  ) {}
}

/** 목록 API 공통 쿼리: page(1부터), size(기본 20, 최대 100) */
export const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  size: z.coerce.number().int().min(1).max(100).default(20),
};
