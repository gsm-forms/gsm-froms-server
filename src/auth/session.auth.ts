import {
  AuthenticationRegistry,
  SessionCookieProvider,
  type SessionRecord,
} from '@nestjs/authentication';
import {
  type ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request, Response } from 'express';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { CSRF_COOKIE, SESSION_COOKIE } from './auth.constants.js';
import { cookieValue, csrfToken, isValidCsrf, setCsrfCookie } from './csrf.js';

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: User;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class SessionAuth extends SessionCookieProvider<User> {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this);
  }

  validate(session: SessionRecord) {
    return this.users.findOneBy({ id: Number(session.userId) });
  }

  // 유효한 세션으로 인증된 요청에만 X-CSRF-Token을 요구한다.
  // 세션이 없거나 만료된 요청은 도용할 권한이 없으니 401로 끝난다 (인증 가드가 판단).
  async authenticate(context: ExecutionContext) {
    const result = await super.authenticate(context);
    if (!result || context.getType() !== 'http') return result;
    const req = context.switchToHttp().getRequest<Request>();
    const token = cookieValue(req.headers.cookie, SESSION_COOKIE)!;
    if (
      !SAFE_METHODS.has(req.method) &&
      !isValidCsrf(token, req.headers['x-csrf-token'])
    ) {
      throw new ForbiddenException('X-CSRF-Token이 없거나 올바르지 않습니다');
    }
    // 프론트가 CSRF 쿠키를 잃어도 다음 요청에서 다시 받는다
    if (cookieValue(req.headers.cookie, CSRF_COOKIE) !== csrfToken(token)) {
      const { expiresAt } = result.session as SessionRecord;
      setCsrfCookie(
        context.switchToHttp().getResponse<Response>(),
        token,
        expiresAt,
      );
    }
    return result;
  }
}
