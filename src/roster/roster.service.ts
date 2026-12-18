import {
  DataGsmClient,
  DataGsmError,
  type GetStudentsResponse,
  RateLimitError,
} from '@themoment-team/datagsm-openapi';
import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Lock, Locks } from '@nestjs/locks';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import type { User } from '../users/user.entity.js';
import { RosterStudent } from './roster-student.entity.js';
import { RosterSync } from './roster-sync.entity.js';
import type { SearchStudents } from './roster.schema.js';
import { escapeLike, RateLimiter, rosterStatus } from './roster.rules.js';

const PAGE_SIZE = 100;
const SAVE_CHUNK = 500;
const LOCK_KEY = 'roster-sync';

const upstreamError = (error: unknown) => {
  if (error instanceof RateLimitError) {
    return new HttpException(
      {
        code: 'RATE_LIMITED',
        message: 'DataGSM 호출 한도를 넘었습니다',
        retryAfter: error.retryAfter?.toString() ?? null,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
  // 응답 본문에 개인정보가 있을 수 있어 원인은 이름만 남긴다
  new Logger(RosterService.name).warn(
    `DataGSM 학생 조회 실패: ${error instanceof DataGsmError ? error.statusCode : String(error)}`,
  );
  return new BadGatewayException('DataGSM에서 학생 명단을 가져오지 못했습니다');
};

@Injectable()
export class RosterService {
  private readonly logger = new Logger(RosterService.name);
  private readonly searchLimit = new RateLimiter(30, 60_000);
  private client?: DataGsmClient;

  constructor(
    @InjectRepository(RosterStudent)
    private readonly students: Repository<RosterStudent>,
    @InjectRepository(RosterSync)
    private readonly syncs: Repository<RosterSync>,
    private readonly config: ConfigService<Env, true>,
    private readonly locks: Locks,
  ) {}

  /** 학생 명단 */
  async status(user: User) {
    this.requireStudent(user);
    let latest = await this.syncs.findOne({ where: {}, order: { id: 'DESC' } });
    if (
      latest?.state === 'SYNCING' &&
      (await this.failOrphaned(undefined, latest.id))
    ) {
      latest = await this.syncs.findOneBy({ id: latest.id });
    }
    const lastOk = await this.syncs.findOne({
      where: { state: 'SUCCEEDED' },
      order: { id: 'DESC' },
    });
    const rows = await this.students
      .createQueryBuilder('r')
      .select('r.grade', 'grade')
      .addSelect('COUNT(*)', 'count')
      .where('r.active = true')
      .groupBy('r.grade')
      .getRawMany<{ grade: number | null; count: string }>();
    const countsByGrade: Record<string, number> = {};
    for (const { grade, count } of rows) {
      countsByGrade[String(grade)] = Number(count);
    }
    return {
      status: rosterStatus(latest?.state, !!lastOk),
      syncedAt: lastOk?.finishedAt ?? null,
      totalCount: rows.reduce((sum, r) => sum + Number(r.count), 0),
      countsByGrade,
    };
  }

  /** 첫 페이지를 받아 보고 나머지는 뒤에서 이어서 받는다. 한도·연결 오류는 여기서 바로 돌려준다 */
  async startSync(user: User): Promise<{ syncId: number }> {
    this.requireOperator(user);
    const client = this.openApi();
    const lock = await this.locks.acquire(LOCK_KEY);
    if (!lock) {
      throw new ConflictException({
        code: 'SYNC_IN_PROGRESS',
        message: '이미 명단을 동기화하고 있습니다',
      });
    }
    try {
      await this.failOrphaned(lock);
      const sync = await this.syncs.save({
        state: 'SYNCING',
        startedAt: new Date(),
        finishedAt: null,
      });
      const first = await this.fetchPage(client, 0).catch(async (error) => {
        await this.finish(sync, 'FAILED');
        throw error;
      });
      void this.syncRest(client, sync, first, lock);
      return { syncId: sync.id };
    } catch (error) {
      await this.release(lock);
      throw error;
    }
  }

  /** 잠금을 잡을 수 있다면 SYNCING으로 남은 행은 서버가 죽어 끝나지 못한 것이라 실패로 바꾼다. 바꿨으면 true */
  private async failOrphaned(held?: Lock, id?: number): Promise<boolean> {
    const lock = held ?? (await this.locks.acquire(LOCK_KEY));
    if (!lock) return false;
    try {
      // 조회가 본 행만 바꾼다. 그 사이 새로 시작된 실행은 건드리지 않는다
      await this.syncs.update(
        id ? { id, state: 'SYNCING' } : { state: 'SYNCING' },
        { state: 'FAILED', finishedAt: new Date() },
      );
      return true;
    } finally {
      if (!held) await this.release(lock);
    }
  }

  // 해제에 실패해도 잠금은 만료되니, 원래 결과를 덮지 않고 남기기만 한다
  private release(lock: Lock) {
    return lock.release().catch((error: unknown) => {
      this.logger.error(`명단 동기화 잠금 해제 실패: ${String(error)}`);
    });
  }

  private async syncRest(
    client: DataGsmClient,
    sync: RosterSync,
    first: Page,
    lock: Lock,
  ) {
    try {
      const all = [...first.students];
      for (let page = 1; page < first.totalPages; page++) {
        all.push(...(await this.fetchPage(client, page)).students);
      }
      await this.save(all, sync);
    } catch (error) {
      this.logger.error(`명단 동기화 실패: ${String(error)}`);
      await this.finish(sync, 'FAILED').catch(() => undefined);
    } finally {
      await this.release(lock);
    }
  }

  // 이미 다른 실행이 실패로 바꾼 행은 건드리지 않는다
  private finish(sync: RosterSync, state: 'FAILED') {
    return this.syncs.update(
      { id: sync.id, state: 'SYNCING' },
      { state, finishedAt: new Date() },
    );
  }

  private async fetchPage(client: DataGsmClient, page: number) {
    try {
      const { data } = await client
        .students()
        .getStudents({ onlyEnrolled: true, page, size: PAGE_SIZE });
      return data;
    } catch (error) {
      throw upstreamError(error);
    }
  }

  // 전부 받은 뒤 한 트랜잭션으로 명단과 성공 기록을 함께 반영해서, 중간에 실패해도 이전 명단이 그대로 남는다
  private save(all: Page['students'], sync: RosterSync) {
    const syncedAt = sync.startedAt;
    const rows = all.map((s) => ({
      datagsmId: String(s.id),
      name: s.name,
      studentNumber: s.studentNumber,
      grade: s.grade,
      classNum: s.classNum,
      active: true,
      syncedAt,
    }));
    return this.students.manager.transaction(async (em) => {
      // 잠금을 잃고 다른 실행이 이 동기화를 실패로 바꿨다면 저장하지 않는다
      const current = await em.getRepository(RosterSync).findOne({
        where: { id: sync.id },
        lock: { mode: 'pessimistic_write' },
      });
      if (current?.state !== 'SYNCING')
        throw new Error('동기화가 이미 끝났습니다');
      const repo = em.getRepository(RosterStudent);
      await repo.update({ active: true }, { active: false });
      for (let i = 0; i < rows.length; i += SAVE_CHUNK) {
        await repo.upsert(rows.slice(i, i + SAVE_CHUNK), ['datagsmId']);
      }
      await em
        .getRepository(RosterSync)
        .update(sync.id, { state: 'SUCCEEDED', finishedAt: new Date() });
    });
  }

  /** 이름 또는 학번으로 찾는다. 이름·학번만 돌려준다 */
  async search(user: User, query: SearchStudents) {
    this.requireStudent(user);
    if (!this.searchLimit.take(user.id)) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: '검색을 너무 자주 하고 있습니다',
          retryAfter: '60',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const qb = this.students
      .createQueryBuilder('r')
      .select(['r.id', 'r.name', 'r.studentNumber'])
      .where('r.active = true');
    if (query.keyword) {
      const like = escapeLike(query.keyword);
      qb.andWhere(
        '(r.name LIKE :contains OR CAST(r.studentNumber AS CHAR) LIKE :prefix)',
        { contains: `%${like}%`, prefix: `${like}%` },
      );
    }
    if (query.grade) qb.andWhere('r.grade = :grade', { grade: query.grade });
    if (query.classNum) {
      qb.andWhere('r.classNum = :classNum', { classNum: query.classNum });
    }
    const found = await qb
      .orderBy('r.studentNumber', 'ASC')
      .limit(query.size)
      .getMany();
    return found.map(({ id, name, studentNumber }) => ({
      id,
      name,
      studentNumber,
    }));
  }

  private requireStudent(user: User) {
    if (user.objectType !== 'STUDENT') {
      throw new ForbiddenException('학생만 사용할 수 있습니다');
    }
  }

  private requireOperator(user: User) {
    const operators = this.config.get('OPERATOR_EMAILS', { infer: true });
    if (!operators.includes(user.email)) {
      throw new ForbiddenException('서비스 운영자만 사용할 수 있습니다');
    }
  }

  private openApi() {
    const apiKey = this.config.get('DATAGSM_OPENAPI_KEY', { infer: true });
    if (!apiKey) {
      throw new ServiceUnavailableException({
        code: 'ROSTER_NOT_CONFIGURED',
        message: 'DataGSM OpenAPI 키가 설정되지 않았습니다',
      });
    }
    return (this.client ??= new DataGsmClient({ apiKey, timeout: 10_000 }));
  }
}

type Page = GetStudentsResponse['data'];
