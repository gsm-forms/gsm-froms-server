import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { LockNotAcquiredError, Locks } from '@nestjs/locks';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { setTimeout } from 'node:timers/promises';
import { LessThan, Repository } from 'typeorm';
import { z } from 'zod';
import { DataGsmToken } from '../auth/datagsm-token.entity.js';
import { DATAGSM_ISSUER, dataGsmUserSchema } from '../auth/datagsm.js';
import { decrypt, encrypt } from '../auth/token-cipher.js';
import type { Env } from '../config/env.schema.js';
import { User } from './user.entity.js';

// 문서: https://docs.datagsm.kr/oauth/http/token-refresh, https://docs.datagsm.kr/oauth/http/userinfo
const TOKEN_URL = `${DATAGSM_ISSUER}/v1/oauth/token`;
const USERINFO_URL = 'https://oauth.resource.datagsm.kr/userinfo';

const tokenSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
});

const reauthRequired = () =>
  new UnauthorizedException({
    code: 'REAUTH_REQUIRED',
    message: 'DataGSM에 다시 로그인해야 합니다',
  });

const upstreamError = () =>
  new BadGatewayException('DataGSM에서 프로필을 가져오지 못했습니다');

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);
  // DataGSM은 이미 쓴 refresh token이 다시 오면 저장된 토큰까지 지우므로 사용자별로 한 번에 하나만 갱신한다
  private readonly refreshing = new Map<number, Promise<User>>();

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(DataGsmToken)
    private readonly tokens: Repository<DataGsmToken>,
    private readonly config: ConfigService<Env, true>,
    private readonly locks: Locks,
  ) {}

  /** DataGSM 프로필을 다시 읽어 저장한다. 같은 사용자의 동시 요청은 결과를 함께 쓴다 */
  refresh(user: User): Promise<User> {
    let running = this.refreshing.get(user.id);
    if (!running) {
      running = this.syncExclusively(user).finally(() =>
        this.refreshing.delete(user.id),
      );
      this.refreshing.set(user.id, running);
    }
    return running;
  }

  /** 다른 인스턴스와도 겹치지 않게 DB 잠금을 잡고 갱신한다 */
  private async syncExclusively(user: User): Promise<User> {
    try {
      return await this.locks.withLock(
        `datagsm-refresh:${user.id}`,
        (lock) => this.sync(user, lock.signal),
        { wait: '15s' },
      );
    } catch (error) {
      if (error instanceof LockNotAcquiredError) throw upstreamError();
      throw error;
    }
  }

  private async sync(
    { id, datagsmId }: User,
    signal: AbortSignal,
  ): Promise<User> {
    const accessToken = await this.rotateToken(id, signal);
    const fetchedAt = new Date();
    const claims = await this.call(USERINFO_URL, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    const parsed = dataGsmUserSchema.safeParse(claims.body);
    if (!claims.ok || !parsed.success || parsed.data.datagsmId !== datagsmId) {
      this.logger.warn(`DataGSM userinfo 실패: ${claims.status}`);
      throw upstreamError();
    }
    // 그 사이 다시 로그인해 저장된 프로필(탈퇴 등)은 이전에 읽은 값으로 되돌리지 않는다
    await this.users.update(
      { id, syncedAt: LessThan(fetchedAt) },
      { ...parsed.data, syncedAt: new Date() },
    );
    return this.users.findOneByOrFail({ id });
  }

  /** refresh token을 새것으로 바꿔 저장하고 access token을 돌려준다 */
  private async rotateToken(
    userId: number,
    signal: AbortSignal,
  ): Promise<string> {
    const row = await this.tokens.findOneBy({ userId });
    if (!row) throw reauthRequired();
    const key = this.config.get('TOKEN_ENCRYPTION_KEY', { infer: true });
    // 그 사이 다시 로그인해 저장된 토큰은 덮어쓰거나 지우지 않는다
    const unchanged = {
      userId,
      refreshTokenEncrypted: row.refreshTokenEncrypted,
    };
    const client = [
      this.config.get('DATAGSM_CLIENT_ID', { infer: true }),
      this.config.get('DATAGSM_CLIENT_SECRET', { infer: true }),
    ]
      .map(encodeURIComponent)
      .join(':');
    // 잠금을 잃었으면 다른 요청이 이미 쓴 토큰일 수 있어 보내지 않는다
    if (signal.aborted) throw upstreamError();
    const response = await this.call(TOKEN_URL, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(client).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: decrypt(row.refreshTokenEncrypted, key),
      }),
    });
    if (response.status === 400 && response.body?.error === 'invalid_grant') {
      const { affected } = await this.tokens.delete(unchanged);
      // 지운 게 없으면 그 사이 다시 로그인해 토큰이 바뀐 것이라 새 토큰으로 다시 갱신한다
      if (!affected) return this.rotateToken(userId, signal);
      throw reauthRequired();
    }
    const parsed = tokenSchema.safeParse(response.body);
    if (!response.ok || !parsed.success) {
      this.logger.warn(`DataGSM 토큰 갱신 실패: ${response.status}`);
      throw upstreamError();
    }
    // 이전 토큰은 이미 폐기됐으니 userinfo를 부르기 전에 저장한다
    await this.saveToken(unchanged, encrypt(parsed.data.refresh_token, key));
    return parsed.data.access_token;
  }

  // 저장하지 못하면 새 토큰을 잃어 다시 로그인해야 하므로, 일시적인 DB 오류는 다시 시도한다
  private async saveToken(
    where: { userId: number; refreshTokenEncrypted: string },
    refreshTokenEncrypted: string,
  ) {
    for (let attempt = 1; ; attempt++) {
      try {
        await this.tokens.update(where, { refreshTokenEncrypted });
        return;
      } catch (error) {
        if (attempt === 3) throw error;
        await setTimeout(200 * attempt);
      }
    }
  }

  private async call(url: string, init: RequestInit) {
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    }).catch((error: unknown) => {
      this.logger.warn(`DataGSM 연결 실패: ${String(error)}`);
      throw upstreamError();
    });
    if (response.status === 429) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'DataGSM 호출 한도를 넘었습니다',
          retryAfter: response.headers.get('retry-after'),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const body = (await response.json().catch(() => null)) as {
      error?: unknown;
    } | null;
    return { ok: response.ok, status: response.status, body };
  }
}
