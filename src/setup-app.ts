import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import express from 'express';
import type { Env } from './config/env.schema.js';
import { setupSwagger } from './swagger.js';

// main.ts와 e2e 테스트가 같은 설정을 쓰도록 모아 둔다
export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  // 다른 출처의 쓰기 요청을 Sec-Fetch-Site·Origin으로 거른다. 세션 요청은 X-CSRF-Token도 검사한다 (auth/session.auth.ts)
  const frontend = app
    .get(ConfigService<Env, true>)
    .get('FRONTEND_URL', { infer: true });
  app.enableCsrfProtection({ trustedOrigins: [new URL(frontend).origin] });
  // 답 200개 × 5000자는 JSON에서 글자당 최대 6바이트라 기본 100KB를 넘는다. 답을 받는 경로만 올린다
  const answersJson = express.json({ limit: '7mb' });
  // 함수로 감싼다: 이름이 jsonParser인 미들웨어가 있으면 Nest가 다른 경로의 기본 파서를 등록하지 않는다
  app.use(
    [
      '/api/v1/forms/:formId/respond/draft',
      '/api/v1/forms/:formId/responses',
      '/api/v1/forms/:formId/preview/responses',
    ],
    (req: express.Request, res: express.Response, next: express.NextFunction) =>
      answersJson(req, res, next),
  );
  setupSwagger(app, frontend);
}
