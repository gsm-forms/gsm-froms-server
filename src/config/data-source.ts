import { DataSource } from 'typeorm';
import { envSchema } from './env.schema.js';
import { typeOrmOptions } from './typeorm.options.js';

// TypeORM CLI 전용. Nest 밖에서 실행되므로 ConfigService 대신 직접 검증한다
export default new DataSource(typeOrmOptions(envSchema.parse(process.env)));
