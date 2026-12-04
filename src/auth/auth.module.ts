import { AuthenticationModule } from '@nestjs/authentication';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from '../config/env.schema.js';
import { User } from '../users/user.entity.js';
import {
  DATAGSM_PROVIDER,
  SESSION_COOKIE,
  SESSION_TTL_MS,
} from './auth.constants.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { DataGsmAccountResolver } from './datagsm-account.resolver.js';
import { DataGsmToken } from './datagsm-token.entity.js';
import { DATAGSM_ISSUER, DATAGSM_SCOPES, dataGsmFetch } from './datagsm.js';
import { OidcState } from './oidc-state.entity.js';
import { TypeOrmOidcStateStore } from './oidc-state.store.js';
import { SessionAuth } from './session.auth.js';
import { Session } from './session.entity.js';
import { TypeOrmSessionStore } from './session.store.js';

// import하면 모든 라우트가 로그인 필수가 된다. 열어 둘 라우트에는 @Public()
@Module({
  imports: [
    TypeOrmModule.forFeature([User, Session, DataGsmToken, OidcState]),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        session: {
          cookieName: SESSION_COOKIE,
          absoluteTtl: SESSION_TTL_MS,
          idleTtl: 0,
          touchInterval: SESSION_TTL_MS,
          trustedOrigins: [
            new URL(config.get('FRONTEND_URL', { infer: true })).origin,
          ],
        },
        oidc: {
          callbackUrl: config.get('DATAGSM_REDIRECT_URI', { infer: true }),
          fetch: dataGsmFetch,
          providers: {
            [DATAGSM_PROVIDER]: {
              issuer: DATAGSM_ISSUER,
              clientId: config.get('DATAGSM_CLIENT_ID', { infer: true }),
              clientSecret: config.get('DATAGSM_CLIENT_SECRET', {
                infer: true,
              }),
              scopes: DATAGSM_SCOPES,
              idTokenAlgorithms: ['RS256' as const],
            },
          },
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TypeOrmSessionStore,
    TypeOrmOidcStateStore,
    SessionAuth,
    DataGsmAccountResolver,
  ],
})
export class AuthModule {}
