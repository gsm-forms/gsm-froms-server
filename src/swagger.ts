import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

// UI: /docs, JSON: /docs-json
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('GSM Forms API')
    .setDescription('광주소프트웨어마이스터고 폼·설문 서비스 API')
    .setVersion('1.0')
    .build();
  SwaggerModule.setup('docs', app, () =>
    SwaggerModule.createDocument(app, config),
  );
}
