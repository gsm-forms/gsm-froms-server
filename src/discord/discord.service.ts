import { OidcService } from '@nestjs/authentication';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { LockNotAcquiredError, Locks } from '@nestjs/locks';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { AsyncLocalStorage } from 'node:async_hooks';
import { Repository } from 'typeorm';
import { type CallbackQuery, withRateLimit } from '../auth/datagsm.js';
import { OidcState } from '../auth/oidc-state.entity.js';
import type { Env } from '../config/env.schema.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ineligibleReason } from '../users/profile.js';
import type { User } from '../users/user.entity.js';
import { DiscordLink } from './discord-link.entity.js';
import { DISCORD_PROVIDER } from './discord.provider.js';
import { isDuplicateEntry } from '../config/db.js';

const upstreamError = (message = 'Discord 서버 참여를 확인하지 못했습니다') =>
  new BadGatewayException(message);

export type DmResult =
  'SENT' | 'DM_BLOCKED' | 'SEND_FAILED' | { retryAfter: number };

// 패키지의 400은 state 불일치, 401은 토큰 교환 실패·세션 변경이다. 401을 그대로 내면 로그아웃으로 보인다
function toCallbackError(error: unknown): unknown {
  if (!(error instanceof HttpException)) return error;
  switch (error.getStatus()) {
    case 400:
      return new BadRequestException({
        code: 'STATE_MISMATCH',
        message: '연동 요청이 없거나 만료되었습니다',
      });
    case 401:
      return new BadRequestException({
        code: 'OAUTH_FAILED',
        message: '디스코드 연동이 완료되지 않았어요. 다시 시도해 주세요',
      });
    default:
      return error;
  }
}

@Injectable()
export class DiscordService {
  private readonly logger = new Logger(DiscordService.name);
  // link()는 인증 패키지를 거쳐 불려서 잠금 신호를 인자로 받을 수 없다
  private readonly lockSignal = new AsyncLocalStorage<AbortSignal>();

  constructor(
    @InjectRepository(DiscordLink)
    private readonly links: Repository<DiscordLink>,
    @InjectRepository(OidcState)
    private readonly states: Repository<OidcState>,
    private readonly locks: Locks,
    private readonly config: ConfigService<Env, true>,
    private readonly notifications: NotificationsService,
    private readonly oidc: OidcService,
  ) {}

  /** 연동을 시작할 수 있는지 확인한다 */
  assertCanLink(user: User): void {
    if (ineligibleReason(user)) {
      throw new ForbiddenException({
        code: 'NOT_ELIGIBLE',
        message: '재학생만 Discord를 연동할 수 있습니다',
      });
    }
    const missing = (
      [
        'DISCORD_CLIENT_ID',
        'DISCORD_CLIENT_SECRET',
        'DISCORD_REDIRECT_URI',
        'DISCORD_BOT_TOKEN',
        'DISCORD_GUILD_ID',
      ] as const
    ).filter((key) => !this.config.get(key, { infer: true }));
    if (missing.length) {
      this.logger.error(`Discord 설정 누락: ${missing.join(', ')}`);
      throw upstreamError('Discord 연동이 설정되지 않았습니다');
    }
  }

  /** Discord 승인 화면 주소 */
  async startLink(user: User): Promise<string> {
    this.assertCanLink(user);
    // state가 저장되기 전에 해제가 끼어들면 그 state가 살아남는다
    const { url } = await this.exclusively(user.id, () =>
      this.oidc.start(DISCORD_PROVIDER, { link: true }),
    );
    return url;
  }

  /** 승인하고 돌아온 요청으로 연동을 끝낸다. 저장은 인증 패키지가 link()를 불러서 한다 */
  async finishLink(
    user: User,
    query: Exclude<CallbackQuery, { error: string }>,
  ): Promise<void> {
    // 승인하는 사이에 졸업·탈퇴가 반영됐을 수 있다
    this.assertCanLink(user);
    const finish = () =>
      this.oidc.finish(DISCORD_PROVIDER, query).catch((error) => {
        throw toCallbackError(error);
      });
    // state를 쓰기 전에 잠가야 그 사이의 해제가 연동을 막는다
    await this.exclusively(user.id, () => withRateLimit(finish, 'Discord'));
  }

  /** OAuth로 확인한 Discord ID를 저장한다. 같은 계정의 이전 연동은 바꾼다 */
  async link(userId: number, discordId: string): Promise<void> {
    if (!/^\d{1,20}$/.test(discordId)) {
      throw upstreamError('Discord 계정을 확인하지 못했습니다');
    }
    if (!(await this.isMember(discordId))) {
      throw new ForbiddenException({
        code: 'NOT_IN_GUILD',
        message: '학교 Discord 서버에 참여한 뒤 다시 시도해 주세요',
      });
    }
    // 잠금을 잃었으면 그 사이 해제됐을 수 있어 저장하지 않는다
    if (this.lockSignal.getStore()?.aborted) {
      throw upstreamError('연동을 저장하지 못했습니다. 다시 시도해 주세요');
    }
    const values = { discordId, linkedAt: new Date() };
    try {
      // upsert는 discordId가 겹칠 때 다른 사람의 행을 고치므로 쓰지 않는다
      const { affected } = await this.links.update({ userId }, values);
      if (!affected) await this.links.insert({ userId, ...values });
    } catch (error) {
      if (!isDuplicateEntry(error)) throw error;
      // 같은 사용자의 동시 콜백이 먼저 저장했으면 성공이다
      if (await this.links.existsBy({ userId, discordId })) return;
      throw new ConflictException({
        code: 'DISCORD_ALREADY_LINKED',
        message: '이미 다른 계정에 연결된 디스코드 계정이에요',
      });
    }
  }

  async status(userId: number) {
    const link = await this.links.findOneBy({ userId });
    // 서버를 나갔을 수 있어 매번 묻는다. Discord 장애로 상태 조회까지 실패시키지는 않는다
    const inGuild = link
      ? await this.isMember(link.discordId).catch(() => null)
      : false;
    return {
      linked: !!link,
      linkedAt: link?.linkedAt ?? null,
      inGuild,
      dmEnabled:
        !!link && (await this.notifications.settings(userId)).discordDm,
    };
  }

  isLinked(userId: number) {
    return this.links.existsBy({ userId });
  }

  /** 진행 중인 연동까지 무효로 만든다 */
  async unlink(userId: number): Promise<void> {
    await this.exclusively(userId, async () => {
      await this.states
        .createQueryBuilder()
        .delete()
        .where("provider = :provider AND link->>'$.userId' = :userId", {
          provider: DISCORD_PROVIDER,
          userId: String(userId),
        })
        .execute();
      await this.links.delete({ userId });
    });
  }

  /** 연동 시작·콜백과 해제가 겹치지 않게 사용자별 DB 잠금을 잡는다 */
  async exclusively<T>(userId: number, run: () => Promise<T>): Promise<T> {
    try {
      return await this.locks.withLock(
        `discord-link:${userId}`,
        (lock) => this.lockSignal.run(lock.signal, run),
        { wait: '30s' },
      );
    } catch (error) {
      if (error instanceof LockNotAcquiredError) {
        throw upstreamError(
          '다른 요청을 처리 중입니다. 잠시 후 다시 시도해 주세요',
        );
      }
      throw error;
    }
  }

  /** 봇으로 DM을 보낸다. 호출 한도에 걸리면 몇 초 뒤에 다시 부를지 돌려준다 */
  async sendDm(discordId: string, content: string): Promise<DmResult> {
    const channel = await this.botPost('users/@me/channels', {
      recipient_id: discordId,
    });
    if (typeof channel === 'string' || 'retryAfter' in channel) return channel;
    const sent = await this.botPost(`channels/${channel.id}/messages`, {
      content,
      allowed_mentions: { parse: [] },
    });
    return typeof sent === 'string' || 'retryAfter' in sent ? sent : 'SENT';
  }

  private async botPost(
    path: string,
    body: object,
  ): Promise<{ id: string } | Exclude<DmResult, 'SENT'>> {
    const token = this.config.get('DISCORD_BOT_TOKEN', { infer: true });
    if (!token) return 'SEND_FAILED';
    // 응답을 못 받은 POST는 갔을 수도 있어 다시 보내지 않는다
    const response = await fetch(`https://discord.com/api/v10/${path}`, {
      method: 'POST',
      headers: {
        authorization: `Bot ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    }).catch((error: unknown) => {
      this.logger.warn(`Discord 연결 실패: ${String(error)}`);
      return null;
    });
    if (!response) return 'SEND_FAILED';
    const json = (await response.json().catch(() => null)) as {
      id?: string;
      code?: number;
      retry_after?: number; // 초
    } | null;
    if (response.ok && json?.id) return { id: json.id };
    if (response.status === 429) {
      const wait = json?.retry_after ?? response.headers.get('retry-after');
      return { retryAfter: Number(wait) || 1 };
    }
    // 50007: DM을 받지 않는 사용자
    if (json?.code === 50007) return 'DM_BLOCKED';
    this.logger.warn(`Discord DM 실패: ${response.status} ${json?.code}`);
    return 'SEND_FAILED';
  }

  /** 설정한 서버 중 한 곳에라도 참여해 있으면 true */
  private async isMember(discordId: string): Promise<boolean> {
    const guilds = this.config
      .get('DISCORD_GUILD_ID', { infer: true })
      ?.split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    const token = this.config.get('DISCORD_BOT_TOKEN', { infer: true });
    if (!guilds?.length || !token) throw upstreamError();
    let failure: unknown;
    for (const guild of guilds) {
      try {
        if (await this.isGuildMember(guild, token, discordId)) return true;
      } catch (error) {
        // 한 서버의 설정이 틀려도 다른 서버의 참여는 인정한다
        failure = error;
      }
    }
    // 확인하지 못한 서버가 있으면 미참여로 단정하지 않는다
    if (failure) throw failure;
    return false;
  }

  private async isGuildMember(
    guild: string,
    token: string,
    discordId: string,
  ): Promise<boolean> {
    const response = await fetch(
      `https://discord.com/api/v10/guilds/${guild}/members/${discordId}`,
      {
        headers: { authorization: `Bot ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      },
    ).catch((error: unknown) => {
      this.logger.warn(`Discord 연결 실패: ${String(error)}`);
      throw upstreamError();
    });
    if (response.ok) return true;
    const body = (await response.json().catch(() => null)) as {
      code?: number;
    } | null;
    // 10007 Unknown Member. 다른 404(길드 ID 오류 등)는 설정 문제다
    if (response.status === 404 && body?.code === 10007) return false;
    if (response.status === 429) {
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: 'Discord 호출 한도를 넘었습니다',
          retryAfter: response.headers.get('retry-after'),
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    this.logger.warn(
      `Discord 서버 참여 확인 실패: ${guild} ${response.status}`,
    );
    throw upstreamError();
  }
}
