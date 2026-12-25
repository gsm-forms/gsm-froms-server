import { ConsoleLogger } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

/** DB 오류의 메시지·parameters·sql에는 학생 답과 개인정보가 들어 있어, 원인을 찾을 값만 남긴다 */
function redact(value: unknown): unknown {
  const isDbError =
    value instanceof QueryFailedError ||
    (value instanceof Error && 'sql' in value);
  if (!isDbError) return value;
  const { name, stack, code, query } = value as Error & {
    code?: string;
    query?: string; // 값 자리가 ?인 쿼리
  };
  const frames = (stack ?? '').split('\n').filter((l) => /^\s+at /.test(l));
  return [`${name}: ${code ?? 'UNKNOWN'}`, query, ...frames]
    .filter(Boolean)
    .join('\n');
}

/** 앱 전체의 로거. 스케줄러처럼 Nest가 직접 남기는 오류도 거친다 */
export class SafeLogger extends ConsoleLogger {
  override error(message: unknown, ...rest: unknown[]) {
    super.error(redact(message), ...rest.map(redact));
  }
}
