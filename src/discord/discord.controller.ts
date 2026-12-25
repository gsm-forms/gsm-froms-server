import { CurrentUser } from '@nestjs/authentication';
import { Controller, Delete, Get, HttpCode, Query, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import { type CallbackQuery, callbackQuerySchema } from '../auth/datagsm.js';
import type { Env } from '../config/env.schema.js';
import { User } from '../users/user.entity.js';
import { DiscordService } from './discord.service.js';

@Controller('users/me/discord')
export class DiscordController {
  constructor(
    private readonly discord: DiscordService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Get('authorize')
  async authorize(
    @CurrentUser() user: User,
    @Res() res: Response,
  ): Promise<void> {
    res.redirect(await this.discord.startLink(user));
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
      await this.discord.finishLink(user, query);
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
