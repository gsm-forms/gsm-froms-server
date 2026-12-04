import {
  ArgumentsHost,
  ConflictException,
  HttpException,
} from '@nestjs/common';
import { z } from 'zod';
import { ApiExceptionFilter } from './api-exception.filter.js';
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

  it('예상 못 한 에러는 내부 내용을 숨김', () => {
    const { status, body } = respond(new Error('db password is wrong'));
    expect(status).toBe(500);
    expect(JSON.stringify(body)).not.toContain('password');
  });
});
