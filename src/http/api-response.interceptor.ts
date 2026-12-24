import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { Page } from './page.js';

@Injectable()
export class ApiResponseInterceptor implements NestInterceptor {
  intercept(_: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      map((data: unknown) => {
        // 파일 내려받기는 감싸지 않는다
        if (data === undefined || data instanceof StreamableFile) return data;
        if (data instanceof Page) return { data: data.items, meta: data.meta };
        return { data, meta: {} };
      }),
    );
  }
}
