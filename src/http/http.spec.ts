import {
  ArgumentsHost,
  ConflictException,
  HttpException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { z } from 'zod';
import { ApiExceptionFilter } from './api-exception.filter.js';
import { lastValueFrom, of } from 'rxjs';
import { ApiResponseInterceptor } from './api-response.interceptor.js';
import { Page } from './page.js';
import { createValidationPipe } from './validation.pipe.js';

function respond(exception: unknown) {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
    setHeader: vi.fn(),
  };
  new ApiExceptionFilter().catch(exception, {
    switchToHttp: () => ({ getResponse: () => res }),
  } as unknown as ArgumentsHost);
  return {
    status: res.status.mock.calls[0][0],
    body: res.json.mock.calls[0][0],
    setHeader: res.setHeader,
  };
}

describe('API 에러 형식', () => {
  it('검증 실패는 VALIDATION_FAILED와 필드별 details', async () => {
    const schema = z.object({ title: z.string().min(1) });
    const error = await createValidationPipe()
      .transform({ title: '' }, { type: 'body', schema })
      .catch((e: unknown) => e);
    const { status, body } = respond(error);
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details[0].field).toBe('title');
  });

  it('예외에 담은 code를 그대로 사용', () => {
    const { body } = respond(
      new ConflictException({ code: 'ALREADY_SUBMITTED' }),
    );
    expect(body.error.code).toBe('ALREADY_SUBMITTED');
  });

  it('retryAfter는 본문 대신 Retry-After 헤더로', () => {
    const { status, body, setHeader } = respond(
      new HttpException({ code: 'RATE_LIMITED', retryAfter: '30' }, 429),
    );
    expect(status).toBe(429);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '30');
    expect(JSON.stringify(body)).not.toContain('retryAfter');
  });

  it('413은 파일 크기 초과와 본문 크기 초과를 구분', () => {
    const file = new PayloadTooLargeException('File too large', {
      cause: Object.assign(new Error(), { name: 'MulterError' }),
    });
    expect(respond(file).body.error.code).toBe('FILE_TOO_LARGE');
    expect(respond(new PayloadTooLargeException()).body.error.code).toBe(
      'PAYLOAD_TOO_LARGE',
    );
  });

  it.each([
    'ER_LOCK_WAIT_TIMEOUT',
    'ER_QUERY_TIMEOUT',
    'PROTOCOL_SEQUENCE_TIMEOUT',
  ])('DB 시간 제한(%s)은 503', (code) => {
    const { status, body } = respond(
      new QueryFailedError(
        'SELECT secret',
        [],
        Object.assign(new Error(), { code }),
      ),
    );
    expect(status).toBe(503);
    expect(body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(body)).not.toContain('secret');
  });

  it('예상 못 한 에러는 내부 내용을 숨김', () => {
    const { status, body } = respond(new Error('db password is wrong'));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('password');
  });
});

describe('성공 응답 형식', () => {
  const wrap = (value: unknown) =>
    lastValueFrom(
      new ApiResponseInterceptor().intercept({} as never, {
        handle: () => of(value),
      }),
    );

  it('값은 { data, meta: {} }', async () => {
    expect(await wrap('ok')).toEqual({ data: 'ok', meta: {} });
  });

  it('Page는 items를 data로, 페이지 정보를 meta로', async () => {
    const meta = { page: 2, size: 1, totalCount: 3 };
    expect(await wrap(new Page(['a'], meta))).toEqual({ data: ['a'], meta });
  });
});
