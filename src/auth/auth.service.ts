import { OidcService, SignInService } from '@nestjs/authentication';
import {
  BadRequestException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import { DATAGSM_PROVIDER, SESSION_COOKIE } from './auth.constants.js';
import { cookieValue } from './csrf.js';
import {
  type CallbackQuery,
  redirectSchema,
  withRateLimit,
} from './datagsm.js';

const oauthFailed = () =>
  new UnauthorizedException({
    code: 'OAUTH_FAILED',
    message: 'DataGSM 로그인에 실패했습니다',
  });

// 콜백 쿼리는 미리 검증했으므로, 패키지가 내는 400은 state·트랜잭션 쿠키가 안 맞는 경우뿐이다
function toCallbackError(error: unknown): unknown {
  if (!(error instanceof HttpException)) return error;
  switch (error.getStatus()) {
    case 400:
      return new BadRequestException({
        code: 'STATE_MISMATCH',
        message: '로그인 요청이 없거나 만료되었습니다',
      });
    case 401:
      return oauthFailed();
    default:
      return error; // 429 RATE_LIMITED, 502 UPSTREAM_ERROR
  }
}

@Injectable()
export class AuthService {
  constructor(
    private readonly oidc: OidcService,
    private readonly signInService: SignInService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** DataGSM 인가 URL */
  async login(redirect: unknown): Promise<string> {
    // 명세의 에러 코드(INVALID_REDIRECT) 때문에 검증 파이프 대신 여기서 zod로 검사한다
    if (redirect !== undefined && !redirectSchema.safeParse(redirect).success) {
      throw new BadRequestException({
        code: 'INVALID_REDIRECT',
        message: '허용되지 않은 redirect입니다',
      });
    }
    const start = () =>
      this.oidc.start(DATAGSM_PROVIDER, { redirectTo: redirect });
    return (await withRateLimit(start)).url;
  }

  /** 세션을 만들고 프론트에서 돌아갈 주소와 새 세션 토큰을 돌려준다 */
  async callback(query: CallbackQuery) {
    if ('error' in query) throw oauthFailed();
    const { url, cookies } = await withRateLimit(() =>
      this.oidc.finish(DATAGSM_PROVIDER, query),
    ).catch((error: unknown) => {
      throw toCallbackError(error);
    });
    const sessionToken = cookies
      .map((cookie) => cookieValue(cookie, SESSION_COOKIE))
      .find(Boolean);
    // 사용자 인증 실패가 아니라 서버 쪽 결함(패키지 동작 변경 등)이라 원인을 남기고 500으로 끝낸다
    if (!sessionToken) {
      throw new Error(`로그인 응답에 ${SESSION_COOKIE} 쿠키가 없습니다`);
    }
    const frontend = this.config.get('FRONTEND_URL', { infer: true });
    return { location: new URL(url, frontend).href, sessionToken };
  }

  async logout(): Promise<void> {
    if (!(await this.signInService.signOut()))
      throw new UnauthorizedException();
  }
}
