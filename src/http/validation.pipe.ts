import {
  BadRequestException,
  StandardSchemaValidationPipe,
} from '@nestjs/common';

export const createValidationPipe = () =>
  new StandardSchemaValidationPipe({
    exceptionFactory: (issues) =>
      new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: '요청 값 검증에 실패했습니다.',
        details: issues.map((issue) => ({
          field: (issue.path ?? [])
            .map((p) => String(typeof p === 'object' ? p.key : p))
            .join('.'),
          message: issue.message,
        })),
      }),
  });
