import {
  AuthenticationRegistry,
  OidcAccountResolver,
  type OidcResolveContext,
  type OAuthTokens,
  type OidcProfile,
} from '@nestjs/authentication';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import { DISCORD_PROVIDER } from '../discord/discord.provider.js';
import { DiscordService } from '../discord/discord.service.js';
import { User } from '../users/user.entity.js';
import { DataGsmToken } from './datagsm-token.entity.js';
import { dataGsmUserSchema } from './datagsm.js';
import { encrypt } from './token-cipher.js';

// 로그인한 DataGSM 계정을 users에 반영한다. 패키지가 resolver를 하나만 받아 Discord 연동도 여기를 거친다.
// 응답 자격 판정은 여기서 하지 않는다.
@Injectable()
export class DataGsmAccountResolver extends OidcAccountResolver {
  private readonly logger = new Logger(DataGsmAccountResolver.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(DataGsmToken)
    private readonly tokens: Repository<DataGsmToken>,
    private readonly config: ConfigService<Env, true>,
    private readonly discord: DiscordService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('oidc', this);
  }

  async resolveUser(
    profile: OidcProfile,
    tokens: OAuthTokens,
    context?: OidcResolveContext,
  ) {
    // Discord는 로그인 수단이 아니다. 로그인한 사용자의 연동만 받는다
    if (profile.provider === DISCORD_PROVIDER) {
      const linkTo = context?.linkTo;
      if (!linkTo) return null;
      await this.discord.link(Number(linkTo.id), profile.subject);
      return { id: String(linkTo.id) };
    }
    const parsed = dataGsmUserSchema.safeParse(profile.claims);
    if (!parsed.success) {
      // 값은 개인정보라 남기지 않고 어긋난 필드 이름만 남긴다
      const fields = parsed.error.issues.map((i) => i.path.join('.'));
      this.logger.warn(`DataGSM userinfo 형식 오류: ${fields.join(', ')}`);
      throw new UnauthorizedException({
        code: 'OAUTH_FAILED',
        message: 'DataGSM 프로필을 읽을 수 없습니다',
      });
    }
    const { datagsmId } = parsed.data;
    await this.users.upsert({ ...parsed.data, syncedAt: new Date() }, [
      'datagsmId',
    ]);
    const user = await this.users.findOneByOrFail({ datagsmId });
    if (tokens.refreshToken) {
      const key = this.config.get('TOKEN_ENCRYPTION_KEY', { infer: true });
      await this.tokens.upsert(
        {
          userId: user.id,
          refreshTokenEncrypted: encrypt(tokens.refreshToken, key),
        },
        ['userId'],
      );
    }
    return { id: String(user.id) };
  }
}
