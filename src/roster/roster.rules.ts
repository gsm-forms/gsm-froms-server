import type { SyncState } from './roster-sync.entity.js';

export type RosterStatus =
  'VERIFIED' | 'PARTIAL' | 'UNKNOWN' | 'SYNCING' | 'FAILED';

// 마지막 동기화가 실패해도 이전에 성공한 명단이 남아 있으면 PARTIAL(오래된 명단)이다
export function rosterStatus(
  latest: SyncState | undefined,
  hasSucceeded: boolean,
): RosterStatus {
  if (!latest) return 'UNKNOWN';
  if (latest === 'SYNCING') return 'SYNCING';
  if (latest === 'SUCCEEDED') return 'VERIFIED';
  return hasSucceeded ? 'PARTIAL' : 'FAILED';
}

/** LIKE의 와일드카드를 글자 그대로 찾도록 이스케이프 */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');

/**
 * 사용자별 호출 제한. 인스턴스가 하나라 메모리에 둔다 (shortcut: 인스턴스를 늘리면 DB·Redis로 옮긴다).
 * `@nestjs/throttler`는 IP 기준이라 사용자 기준 가드를 따로 만들어야 해서, 학생 검색 한 곳만 쓰는 지금은 쓰지 않는다.
 * 제한할 라우트가 늘면 바꾼다
 */
export class RateLimiter {
  private readonly hits = new Map<number, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /** 한도 안이면 true. 한도를 넘으면 false */
  take(key: number, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter(
      (t) => now - t < this.windowMs,
    );
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}
