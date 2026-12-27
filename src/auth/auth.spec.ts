import { cookieValue, csrfToken, isValidCsrf } from './csrf.js';
import { dataGsmFetch, redirectSchema, withRateLimit } from './datagsm.js';
import { decrypt, encrypt } from './token-cipher.js';

describe('auth', () => {
  it('상대 경로 redirect만 허용', () => {
    const ok = (v: unknown) => redirectSchema.safeParse(v).success;
    for (const good of ['/', '/forms/1?tab=a#b']) expect(ok(good)).toBe(true);
    for (const bad of [
      '',
      'forms',
      '//evil.com',
      '/\\evil.com',
      'https://evil.com',
      '/a\r\nb',
      '/\t/evil.com',
      ['/a', '/b'],
      `/${'a'.repeat(2048)}`,
    ]) {
      expect(ok(bad)).toBe(false);
    }
  });

  it('Cookie 헤더와 Set-Cookie 값에서 같은 방식으로 읽는다', () => {
    expect(cookieValue('a=1; __Host-sid=t=k; b=2', '__Host-sid')).toBe('t=k');
    expect(cookieValue('__Host-sid=tok; Path=/; HttpOnly', '__Host-sid')).toBe(
      'tok',
    );
    expect(cookieValue('x__Host-sid=1', '__Host-sid')).toBeUndefined();
    expect(cookieValue(undefined, 'a')).toBeUndefined();
  });

  it('CSRF 토큰은 세션마다 다르다', () => {
    expect(isValidCsrf('a', csrfToken('a'))).toBe(true);
    expect(isValidCsrf('a', csrfToken('b'))).toBe(false);
    expect(isValidCsrf('a', undefined)).toBe(false);
    expect(isValidCsrf('a', [csrfToken('a')])).toBe(false);
  });

  it('토큰 암호화는 복원되고 변조를 거부한다', () => {
    const key = Buffer.alloc(32, 1).toString('base64');
    const stored = encrypt('refresh-token', key);
    expect(stored).not.toContain('refresh-token');
    expect(encrypt('refresh-token', key)).not.toBe(stored);
    expect(decrypt(stored, key)).toBe('refresh-token');
    const tampered = Buffer.from(stored, 'base64');
    tampered[tampered.length - 1] ^= 1;
    expect(() => decrypt(tampered.toString('base64'), key)).toThrow();
  });
});

describe('dataGsmFetch 재시도', () => {
  afterEach(() => vi.unstubAllGlobals());
  const failure = (code: string) =>
    new TypeError('fetch failed', { cause: { code } });

  it.each([
    ['GET', 'UND_ERR_SOCKET', 3],
    ['POST', 'UND_ERR_CONNECT_TIMEOUT', 2],
    // 요청이 갔을 수 있으면 인증 코드를 다시 보내지 않는다
    ['POST', 'UND_ERR_SOCKET', 1],
  ])('%s %s → %i번', async (method, code, calls) => {
    const fetch = vi.fn().mockRejectedValue(failure(code));
    vi.stubGlobal('fetch', fetch);
    await expect(
      dataGsmFetch('https://example.com', { method }),
    ).rejects.toThrow('fetch failed');
    expect(fetch).toHaveBeenCalledTimes(calls);
  });

  it('조회는 다시 보내 성공하면 그 응답을 준다', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(failure('UND_ERR_SOCKET'))
      .mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetch);
    const response = await dataGsmFetch('https://example.com');
    expect(await response.text()).toBe('ok');
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('withRateLimit', () => {
  afterEach(() => vi.unstubAllGlobals());
  const limited = () =>
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(null, { status: 429, headers: { 'retry-after': '7' } }),
        ),
    );

  it('429 뒤에 실패하면 RATE_LIMITED로 바꾼다', async () => {
    limited();
    await expect(
      withRateLimit(async () => {
        await dataGsmFetch('https://example.com');
        throw new Error('패키지 오류');
      }),
    ).rejects.toMatchObject({
      status: 429,
      response: { code: 'RATE_LIMITED', retryAfter: '7' },
    });
  });

  it('429가 없었으면 원래 오류를, 성공하면 결과를 그대로 둔다', async () => {
    await expect(
      withRateLimit(async () => {
        throw new Error('원래 오류');
      }),
    ).rejects.toThrow('원래 오류');
    limited();
    await expect(
      withRateLimit(async () => {
        await dataGsmFetch('https://example.com');
        return 1;
      }),
    ).resolves.toBe(1);
  });
});
