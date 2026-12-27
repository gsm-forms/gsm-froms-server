import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { QueryFailedError } from 'typeorm';

// API 명세서의 공통 에러 코드 중 상태 코드만으로 정해지는 것. 나머지는 예외에 { code }를 담아 던진다.
const DEFAULT_CODES: Record<number, string> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  413: 'PAYLOAD_TOO_LARGE', // 본문 파서의 크기 제한
  429: 'RATE_LIMITED',
  502: 'UPSTREAM_ERROR',
};

// DB 시간 제한에 걸린 오류. 서버 고장이 아니라 잠시 뒤 다시 하면 되는 상황이다
const DB_TIMEOUT_CODES = [
  'ER_LOCK_WAIT_TIMEOUT',
  'ER_QUERY_TIMEOUT',
  'PROTOCOL_SEQUENCE_TIMEOUT',
];

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    if (
      exception instanceof QueryFailedError &&
      DB_TIMEOUT_CODES.includes(
        (exception.driverError as Error & { code?: string }).code ?? '',
      )
    ) {
      this.logger.error(exception);
      exception = new ServiceUnavailableException('Database request timed out');
    }
    if (!(exception instanceof HttpException)) {
      this.logger.error(exception);
      res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
      });
      return;
    }
    const status = exception.getStatus();
    const body = exception.getResponse() as {
      code?: string;
      message?: string | string[];
      details?: unknown;
      retryAfter?: string | null; // 429에서 Retry-After 헤더로 보낸다
    };
    if (body.retryAfter) res.setHeader('Retry-After', body.retryAfter);
    // Nest가 multer의 파일 크기 초과를 413으로 바꿀 때 원래 에러를 cause에 남긴다
    const multerLimit =
      status === 413 && (exception.cause as Error)?.name === 'MulterError';
    res.status(status).json({
      error: {
        code: multerLimit
          ? 'FILE_TOO_LARGE'
          : (body.code ?? DEFAULT_CODES[status] ?? HttpStatus[status]),
        message: [body.message ?? exception.message].flat().join('; '),
        details: body.details,
      },
    });
  }
}
