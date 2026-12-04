import type { Response } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { CSRF_COOKIE } from './auth.constants.js';

// 세션 토큰에서 만들어 내므로 따로 저장하지 않고, 다른 세션의 토큰은 통과하지 못한다
export const csrfToken = (sessionToken: string) =>
  createHmac('sha256', sessionToken).update('csrf').digest('base64url');

export function isValidCsrf(sessionToken: string, given: unknown): boolean {
  const a = Buffer.from(typeof given === 'string' ? given : '');
  const b = Buffer.from(csrfToken(sessionToken));
  return a.length === b.length && timingSafeEqual(a, b);
}

// Cookie 헤더(`a=1; b=2`)와 Set-Cookie 값(`a=1; Path=/`) 모두에서 쿠키 하나를 읽는다. 첫 번째가 이긴다
export function cookieValue(header: string | undefined, name: string) {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1);
  }
  return undefined;
}

const COOKIE_OPTIONS = { secure: true, sameSite: 'lax', path: '/' } as const;

export const setCsrfCookie = (
  res: Response,
  sessionToken: string,
  expires: Date,
) =>
  res.cookie(CSRF_COOKIE, csrfToken(sessionToken), {
    ...COOKIE_OPTIONS,
    expires,
  });

export const clearCsrfCookie = (res: Response) =>
  res.clearCookie(CSRF_COOKIE, COOKIE_OPTIONS);
