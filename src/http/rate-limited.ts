import { HttpException, HttpStatus } from '@nestjs/common';

/** `retryAfter`는 ApiExceptionFilter가 Retry-After 헤더로 보낸다 */
export const rateLimited = (message: string, retryAfter: string | null) =>
  new HttpException(
    { code: 'RATE_LIMITED', message, retryAfter },
    HttpStatus.TOO_MANY_REQUESTS,
  );
