import { Public } from '@nestjs/authentication';
import { Controller, Get, HttpCode, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { SESSION_TTL_MS } from './auth.constants.js';
import { AuthService } from './auth.service.js';
import { clearCsrfCookie, setCsrfCookie } from './csrf.js';
import { type CallbackQuery, callbackQuerySchema } from './datagsm.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('login')
  async login(
    @Query('redirect') redirect: unknown,
    @Res() res: Response,
  ): Promise<void> {
    res.redirect(await this.auth.login(redirect));
  }

  @Public()
  @Get('callback')
  async callback(
    @Query({ schema: callbackQuerySchema }) query: CallbackQuery,
    @Res() res: Response,
  ): Promise<void> {
    const { location, sessionToken } = await this.auth.callback(query);
    setCsrfCookie(res, sessionToken, new Date(Date.now() + SESSION_TTL_MS));
    res.redirect(location);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout();
    clearCsrfCookie(res);
  }
}
