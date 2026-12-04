import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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
  setupSwagger(app);
}
