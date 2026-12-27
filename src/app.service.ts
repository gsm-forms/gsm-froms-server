import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

@Injectable()
export class AppService {
  private readonly logger = new Logger(AppService.name);

  constructor(private readonly dataSource: DataSource) {}

  async health(): Promise<{ status: 'ok' }> {
    try {
      await this.dataSource.query('SELECT 1');
    } catch (error) {
      this.logger.error('헬스체크 DB 확인 실패', error);
      throw new ServiceUnavailableException({
        code: 'UNHEALTHY',
        message: 'Database is unavailable',
      });
    }
    return { status: 'ok' };
  }
}
