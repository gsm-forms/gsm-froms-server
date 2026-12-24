import type { OidcProviderConfig } from '@nestjs/authentication';
import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';

export const DISCORD_PROVIDER = 'discord';

// 문서: https://discord.com/developers/docs/topics/oauth2
export function discordProvider(
  config: ConfigService<Env, true>,
): OidcProviderConfig | undefined {
  const clientId = config.get('DISCORD_CLIENT_ID', { infer: true });
  const clientSecret = config.get('DISCORD_CLIENT_SECRET', { infer: true });
  if (!clientId || !clientSecret) return undefined;
  return {
    kind: 'oauth2',
    clientId,
    clientSecret,
    scopes: ['identify'],
    authorizationEndpoint: 'https://discord.com/oauth2/authorize',
    tokenEndpoint: 'https://discord.com/api/oauth2/token',
    userinfoEndpoint: 'https://discord.com/api/users/@me',
    profile: (me: { id?: unknown }) => ({
      provider: DISCORD_PROVIDER,
      // 형식은 저장하기 전에 DiscordService가 확인한다
      subject: String(me.id),
      emailVerified: false,
      claims: {},
    }),
  };
}
