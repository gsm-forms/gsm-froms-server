import type { ConfigService } from '@nestjs/config';
import type { Locks } from '@nestjs/locks';
import type { Repository } from 'typeorm';
import type { DataGsmToken } from '../auth/datagsm-token.entity.js';
import { decrypt, encrypt } from '../auth/token-cipher.js';
import type { Env } from '../config/env.schema.js';
import type { User } from './user.entity.js';
import { UsersService } from './users.service.js';

const key = Buffer.alloc(32, 1).toString('base64');
const user = { id: 1, datagsmId: '10' } as User;
const tokens = { access_token: 'a', refresh_token: 'next' };
const profile = { id: 10, email: 'a@gsm.hs.kr', status: 'ACTIVE' };

function setup(...responses: Response[]) {
  const fetch = vi.fn();
  for (const r of responses) fetch.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', fetch);
  const users = { update: vi.fn(), findOneByOrFail: vi.fn(async () => user) };
  const repo = {
    findOneBy: vi.fn(async () => ({
      refreshTokenEncrypted: encrypt('old', key),
    })),
    update: vi.fn(),
    delete: vi.fn().mockResolvedValue({ affected: 1 }),
  };
  const service = new UsersService(
    users as unknown as Repository<User>,
    repo as unknown as Repository<DataGsmToken>,
    { get: () => key } as unknown as ConfigService<Env, true>,
    {
      withLock: (_: string, fn: (l: unknown) => unknown) =>
        fn({ signal: new AbortController().signal }),
    } as unknown as Locks,
  );
  return { service, fetch, users, repo };
}

describe('UsersService.refresh', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('동시 요청은 토큰을 한 번만 쓰고 새 토큰을 저장한다', async () => {
    const { service, fetch, repo } = setup(
      Response.json(tokens),
      Response.json(profile),
    );
    await Promise.all([service.refresh(user), service.refresh(user)]);
    expect(fetch).toHaveBeenCalledTimes(2);
    const [, saved] = repo.update.mock.calls[0];
    expect(decrypt(saved.refreshTokenEncrypted, key)).toBe('next');
  });

  it('다른 사람의 프로필이면 저장하지 않는다', async () => {
    const { service, users } = setup(
      Response.json(tokens),
      Response.json({ ...profile, id: 11 }),
    );
    await expect(service.refresh(user)).rejects.toMatchObject({ status: 502 });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('폐기된 토큰은 지우고 다시 로그인하게 한다', async () => {
    const { service, repo } = setup(
      Response.json({ error: 'invalid_grant' }, { status: 400 }),
    );
    await expect(service.refresh(user)).rejects.toMatchObject({
      response: { code: 'REAUTH_REQUIRED' },
    });
    expect(repo.delete).toHaveBeenCalled();
  });

  it('호출 한도는 Retry-After와 함께 429', async () => {
    const { service, repo } = setup(
      new Response(null, { status: 429, headers: { 'retry-after': '3' } }),
    );
    await expect(service.refresh(user)).rejects.toMatchObject({
      response: { code: 'RATE_LIMITED', retryAfter: '3' },
    });
    expect(repo.delete).not.toHaveBeenCalled();
  });
});
