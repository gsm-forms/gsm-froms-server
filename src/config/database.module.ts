import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { Env } from './env.schema.js';
import { queryTimeoutOptions } from './query-timeout.js';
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
  }),
  dataSourceFactory: async (options) => {
    // 마이그레이션은 오래 걸릴 수 있어 제한 없는 별도 연결에서 먼저 적용한다 (단일 인스턴스 전제)
    const migrator = new DataSource({ ...options!, migrationsRun: true });
    await migrator.initialize();
    await migrator.destroy();
    return new DataSource({
      ...(options as ReturnType<typeof typeOrmOptions>),
      ...queryTimeoutOptions,
    });
  },
});
