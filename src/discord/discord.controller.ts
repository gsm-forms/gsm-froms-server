import { CurrentUser, OidcService } from '@nestjs/authentication';
import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Query,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import {
  type CallbackQuery,
  callbackQuerySchema,
  withRateLimit,
} from '../auth/datagsm.js';
import type { Env } from '../config/env.schema.js';
import { User } from '../users/user.entity.js';
import { DISCORD_PROVIDER } from './discord.provider.js';
import { DiscordService } from './discord.service.js';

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

@Controller('users/me/discord')
export class DiscordController {
  constructor(
    private readonly discord: DiscordService,
    private readonly oidc: OidcService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get('authorize')
  async authorize(
    @CurrentUser() user: User,
    @Res() res: Response,
  ): Promise<void> {
    this.discord.assertCanLink(user);
    // state가 저장되기 전에 해제가 끼어들면 그 state가 살아남는다
    const { url } = await this.discord.exclusively(user.id, () =>
      this.oidc.start(DISCORD_PROVIDER, { link: true }),
    );
    res.redirect(url);
  }

  @Get('callback')
  async callback(
    @CurrentUser() user: User,
    @Query({ schema: callbackQuerySchema }) query: CallbackQuery,
    @Res() res: Response,
  ): Promise<void> {
    const settings = new URL(
      '/settings',
      this.config.get('FRONTEND_URL', { infer: true }),
    );
    // 사용자가 Discord 승인을 취소한 경우
    if ('error' in query) {
      settings.searchParams.set('discord', 'cancelled');
    } else {
      // 승인하는 사이에 졸업·탈퇴가 반영됐을 수 있다
      this.discord.assertCanLink(user);
      const finish = () =>
        this.oidc.finish(DISCORD_PROVIDER, query).catch((error) => {
          throw toCallbackError(error);
        });
      // state를 쓰기 전에 잠가야 그 사이의 해제가 연동을 막는다
      await this.discord.exclusively(user.id, () =>
        withRateLimit(finish, 'Discord'),
      );
    }
    res.redirect(settings.href);
  }

  @Get()
  status(@CurrentUser() user: User) {
    return this.discord.status(user.id);
  }

  @Delete()
  @HttpCode(204)
  async unlink(@CurrentUser() user: User): Promise<void> {
    await this.discord.unlink(user.id);
  }
}
