import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';

@Injectable()
export class ApiResponseInterceptor implements NestInterceptor {
  intercept(_: ExecutionContext, next: CallHandler): Observable<unknown> {
    // shortcut: meta는 항상 비어 있음, 첫 페이지네이션 API에서 채우는 방법을 추가
    return next
      .handle()
      .pipe(
        map((data: unknown) =>
          data === undefined ? undefined : { data, meta: {} },
        ),
      );
  }
}
