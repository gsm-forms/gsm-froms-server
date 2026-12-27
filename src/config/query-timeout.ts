import { Logger } from '@nestjs/common';
import mysql, { type PoolConnection, type PoolOptions } from 'mysql2';
import {
  AdvancedConsoleLogger,
  type DataSourceOptions,
  EventSubscriber,
  type AfterQueryEvent,
  type EntitySubscriberInterface,
} from 'typeorm';

// SELECT 실행(ms), 행 잠금 대기(초), 메타데이터 잠금 대기(초). DB가 먼저 끊도록 앱의 제한보다 짧다
const LIMITS =
  'SET SESSION max_execution_time = 10000, innodb_lock_wait_timeout = 10, lock_wait_timeout = 10';
/** DB가 못 끊는 경우(응답 없음, 오래 도는 쓰기)에 앱이 기다리는 시간(ms) */
const QUERY_TIMEOUT_MS = 15_000;

const logger = new Logger('Database');

// 시간을 넘긴 연결은 앞 쿼리에 묶여 있어 다시 쓸 수 없다
function drop(connection: PoolConnection) {
  // destroy()를 바로 부르면 같은 연결에서 차례를 기다리던 쿼리가 영영 끝나지 않는다.
  // 소켓을 먼저 끊어 그 쿼리들에 오류를 돌려준 뒤 풀에서 뺀다
  const { stream } = connection as unknown as {
    stream: NodeJS.ReadWriteStream;
  };
  stream.once('close', () => connection.destroy());
  (stream as unknown as { destroy(): void }).destroy();
}

const limitedMysql = {
  createPool(options: PoolOptions) {
    const pool = mysql.createPool(options);
    pool.on('connection', (connection) => {
      // 제한을 못 건 연결은 쓰지 않는다
      connection.query({ sql: LIMITS, timeout: QUERY_TIMEOUT_MS }, (error) => {
        if (error) drop(connection);
      });
    });
    return pool;
  },
};

@EventSubscriber()
class KillTimedOutQuery implements EntitySubscriberInterface {
  async afterQuery({ error, queryRunner, dataSource }: AfterQueryEvent) {
    if (
      (error as { code?: string } | undefined)?.code !==
      'PROTOCOL_SEQUENCE_TIMEOUT'
    )
      return;
    const connection = (await queryRunner.connect()) as PoolConnection;
    drop(connection);
    // 연결을 끊어도 DB의 쿼리는 계속 돈다. 요청은 KILL을 기다리지 않는다
    dataSource
      .query('KILL ?', [connection.threadId])
      .catch((e: unknown) => logger.error('시간을 넘긴 쿼리 KILL 실패', e));
  }
}

// TypeORM 기본 로거는 느린 쿼리의 파라미터(학생 답, 개인정보)까지 남긴다
class SlowQueryLogger extends AdvancedConsoleLogger {
  override logQuerySlow(time: number, query: string) {
    logger.warn(`느린 쿼리 ${Math.round(time)}ms: ${query}`);
  }
}

/** 앱의 DB 연결에만 더하는 설정. 마이그레이션에는 쓰지 않는다 */
export const queryTimeoutOptions: Pick<
  Extract<DataSourceOptions, { type: 'mysql' | 'mariadb' }>,
  | 'driver'
  | 'maxQueryExecutionTime'
  | 'enableQueryTimeout'
  | 'subscribers'
  | 'logger'
> = {
  driver: limitedMysql,
  maxQueryExecutionTime: QUERY_TIMEOUT_MS,
  enableQueryTimeout: true,
  subscribers: [KillTimedOutQuery],
  logger: new SlowQueryLogger(),
};
