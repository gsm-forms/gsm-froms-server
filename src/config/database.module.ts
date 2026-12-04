import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from './env.schema.js';
import { typeOrmOptions } from './typeorm.options.js';

export const DatabaseModule = TypeOrmModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>) => ({
    ...typeOrmOptions({
      DB_HOST: config.get('DB_HOST', { infer: true }),
      DB_PORT: config.get('DB_PORT', { infer: true }),
      DB_USER: config.get('DB_USER', { infer: true }),
      DB_PASSWORD: config.get('DB_PASSWORD', { infer: true }),
      DB_NAME: config.get('DB_NAME', { infer: true }),
    }),
    migrationsRun: true, // 서버 시작 때 미적용 마이그레이션 적용 (단일 인스턴스 전제)
  }),
});
