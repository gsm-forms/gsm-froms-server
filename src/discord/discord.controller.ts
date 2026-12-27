import { CurrentUser } from '@nestjs/authentication';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  Logger,
  Query,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { type CallbackQuery, callbackQuerySchema } from '../auth/datagsm.js';
import type { Env } from '../config/env.schema.js';
import { User } from '../users/user.entity.js';
import { DiscordService } from './discord.service.js';

@Controller('users/me/discord')
export class DiscordController {
  private readonly logger = new Logger(DiscordController.name);

  constructor(
    private readonly discord: DiscordService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get('authorize')
  async authorize(
    @CurrentUser() user: User,
    @Res() res: Response,
  ): Promise<void> {
    res.redirect(
      await this.discord.startLink(user).catch((error) => this.failed(error)),
    );
  }

  @Get('callback')
  async callback(
    @CurrentUser() user: User,
    @Query({ schema: callbackQuerySchema }) query: CallbackQuery,
    @Res() res: Response,
  ): Promise<void> {
    // 사용자가 Discord 승인을 취소한 경우. invalid_request는 쿼리가 잘못된 것이라 취소가 아니다
    if ('error' in query) {
      const result =
        query.error === 'invalid_request' ? 'OAUTH_FAILED' : 'cancelled';
      return res.redirect(this.settingsUrl(result));
    }
    res.redirect(
      await this.discord.finishLink(user, query).then(
        () => this.settingsUrl(),
        (error) => this.failed(error),
      ),
    );
  }

  // 브라우저가 직접 여는 주소라 JSON 대신 프론트의 설정 화면으로 보낸다. 서버 결함(500)은 그대로 둔다
  private failed(error: unknown): string {
    if (!(error instanceof HttpException)) throw error;
    const code =
      (error.getResponse() as { code?: string }).code ?? 'UPSTREAM_ERROR';
    this.logger.warn(`Discord 연동 실패: ${code} ${error.message}`);
    return this.settingsUrl(code);
  }

  private settingsUrl(result?: string): string {
    const url = new URL(
      '/settings',
      this.config.get('FRONTEND_URL', { infer: true }),
    );
    if (result) url.searchParams.set('discord', result);
    return url.href;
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
