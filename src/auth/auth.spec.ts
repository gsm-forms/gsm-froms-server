import { cookieValue, csrfToken, isValidCsrf } from './csrf.js';
import { redirectSchema } from './datagsm.js';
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
