import { escapeLike, RateLimiter, rosterStatus } from './roster.rules.js';

describe('rosterStatus', () => {
  it.each([
    [undefined, false, 'UNKNOWN'],
    ['SYNCING', true, 'SYNCING'],
    ['SUCCEEDED', true, 'VERIFIED'],
    ['FAILED', true, 'PARTIAL'],
    ['FAILED', false, 'FAILED'],
  ] as const)('%s, 성공 이력 %s → %s', (latest, ok, expected) => {
    expect(rosterStatus(latest, ok)).toBe(expected);
  });
});

describe('escapeLike', () => {
  it('와일드카드를 이스케이프한다', () => {
    expect(escapeLike('a%b_c\\')).toBe('a\\%b\\_c\\\\');
  });
});

describe('RateLimiter', () => {
  it('창 안에서 한도를 넘으면 막고, 창이 지나면 다시 허용한다', () => {
    const limiter = new RateLimiter(2, 1000);
    expect(limiter.take(1, 0)).toBe(true);
    expect(limiter.take(1, 10)).toBe(true);
    expect(limiter.take(1, 20)).toBe(false);
    expect(limiter.take(2, 20)).toBe(true); // 다른 사용자는 별개
    expect(limiter.take(1, 1001)).toBe(true);
  });
});
