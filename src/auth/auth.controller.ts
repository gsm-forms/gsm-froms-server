import { Public } from '@nestjs/authentication';
import {
  Controller,
  Get,
  HttpCode,
  HttpException,
  Logger,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import type { Env } from '../config/env.schema.js';
import { SESSION_TTL_MS } from './auth.constants.js';
import { AuthService } from './auth.service.js';
import { clearCsrfCookie, setCsrfCookie } from './csrf.js';
import { type CallbackQuery, callbackQuerySchema } from './datagsm.js';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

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
    try {
      const { location, sessionToken } = await this.auth.callback(query);
      setCsrfCookie(res, sessionToken, new Date(Date.now() + SESSION_TTL_MS));
      res.redirect(location);
    } catch (error) {
      res.redirect(this.loginFailed(error));
    }
  }

  // 브라우저가 직접 여는 주소라 JSON 대신 프론트의 로그인 화면으로 보낸다. 서버 결함(500)은 그대로 둔다
  private loginFailed(error: unknown): string {
    if (!(error instanceof HttpException)) throw error;
    const code =
      (error.getResponse() as { code?: string }).code ?? 'UPSTREAM_ERROR';
    this.logger.warn(`로그인 콜백 실패: ${code} ${error.message}`);
    const url = new URL(
      '/login',
      this.config.get('FRONTEND_URL', { infer: true }),
    );
    url.searchParams.set('error', code);
    return url.href;
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout();
    clearCsrfCookie(res);
  }
}
