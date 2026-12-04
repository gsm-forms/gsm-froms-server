import type { INestApplication } from '@nestjs/common';
import { setupSwagger } from './swagger.js';

// main.ts와 e2e 테스트가 같은 설정을 쓰도록 모아 둔다
export function setupApp(app: INestApplication): void {
  app.setGlobalPrefix('api/v1');
  app.enableShutdownHooks();
  setupSwagger(app);
}
