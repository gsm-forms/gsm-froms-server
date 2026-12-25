import type { OidcService } from '@nestjs/authentication';
import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Lock, Locks } from '@nestjs/locks';
import type { Repository } from 'typeorm';
import type { OidcState } from '../auth/oidc-state.entity.js';
import type { Env } from '../config/env.schema.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { User } from '../users/user.entity.js';
import type { DiscordLink } from './discord-link.entity.js';
import { DiscordService } from './discord.service.js';

const student = {
  status: 'ACTIVE',
  objectType: 'STUDENT',
  name: '테스트',
  studentRole: 'GENERAL_STUDENT',
  studentNumber: 1101,
  grade: 1,
  classNum: 1,
} satisfies Partial<User>;

const env: Record<string, string> = {
  DISCORD_CLIENT_ID: 'client',
  DISCORD_CLIENT_SECRET: 'secret',
  DISCORD_REDIRECT_URI: 'http://localhost/callback',
  DISCORD_BOT_TOKEN: 'bot',
  DISCORD_GUILD_ID: '1000',
};

describe('DiscordService', () => {
  const links = {
    update: vi.fn(),
    insert: vi.fn(),
    existsBy: vi.fn(),
    findOneBy: vi.fn(),
  };
  const fetchMock = vi.fn<() => Promise<Response>>();
  const service = (
    values = env,
    locks = {} as Locks,
    oidc = {} as OidcService,
  ) =>
    new DiscordService(
      links as unknown as Repository<DiscordLink>,
      {} as Repository<OidcState>,
      locks,
      {
        get: (key: string) => values[key],
      } as unknown as ConfigService<Env, true>,
      {
        settings: async () => ({ inApp: true, discordDm: false }),
      } as unknown as NotificationsService,
      oidc,
    );
  const duplicate = Object.assign(new Error(), { code: 'ER_DUP_ENTRY' });

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async () => Response.json({}));
    links.update.mockResolvedValue({ affected: 0 });
  });
  afterAll(() => vi.unstubAllGlobals());

  it('재학생이 아니면 NOT_ELIGIBLE, 설정이 빠지면 502', () => {
    expect(() => service().assertCanLink(student as User)).not.toThrow();
    expect(() =>
      service().assertCanLink({ ...student, studentRole: 'GRADUATE' } as User),
    ).toThrow(expect.objectContaining({ status: 403 }));
    expect(() =>
      service({ ...env, DISCORD_BOT_TOKEN: '' }).assertCanLink(student as User),
    ).toThrow(expect.objectContaining({ status: 502 }));
  });

  it('여러 서버 중 한 곳에만 참여해도 연동하고, 확인 못 한 서버가 있으면 502', async () => {
    const many = service({ ...env, DISCORD_GUILD_ID: '1000, 2000' });
    const unknownMember = () =>
      Promise.resolve(Response.json({ code: 10007 }, { status: 404 }));
    const broken = () =>
      Promise.resolve(Response.json({ code: 10004 }, { status: 404 }));

    fetchMock.mockImplementationOnce(broken);
    await many.link(1, '123');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockImplementationOnce(broken);
    fetchMock.mockImplementationOnce(unknownMember);
    await expect(many.link(1, '123')).rejects.toMatchObject({ status: 502 });

    fetchMock.mockImplementation(unknownMember);
    await expect(many.link(1, '123')).rejects.toMatchObject({ status: 403 });
  });

  it('숫자가 아닌 Discord ID는 저장하지 않는다', async () => {
    await expect(service().link(1, 'undefined')).rejects.toMatchObject({
      status: 502,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(links.update).not.toHaveBeenCalled();
  });

  it('이미 연동한 계정은 고치고, 처음이면 추가한다', async () => {
    links.update.mockResolvedValueOnce({ affected: 1 });
    await service().link(1, '123');
    expect(links.insert).not.toHaveBeenCalled();
    await service().link(1, '123');
    expect(links.insert).toHaveBeenCalledOnce();
  });

  it('중복 키는 남의 것이면 409, 내 동시 콜백이면 성공', async () => {
    links.insert.mockRejectedValue(duplicate);
    links.existsBy.mockResolvedValueOnce(false);
    await expect(service().link(1, '123')).rejects.toMatchObject({
      response: { code: 'DISCORD_ALREADY_LINKED' },
    });
    links.existsBy.mockResolvedValueOnce(true);
    await expect(service().link(1, '123')).resolves.toBeUndefined();
  });

  it('잠금을 잃은 콜백은 저장하지 않는다', async () => {
    const lost = {
      withLock: (_: string, run: (lock: Lock) => unknown) =>
        run({ signal: AbortSignal.abort() } as Lock),
    } as unknown as Locks;
    const discord = service(env, lost);
    await expect(
      discord.exclusively(1, () => discord.link(1, '123')),
    ).rejects.toMatchObject({ status: 502 });
    expect(links.update).not.toHaveBeenCalled();
  });

  it.each<[string, () => Response, number]>([
    ['서버 미참여', () => Response.json({ code: 10007 }, { status: 404 }), 403],
    ['없는 서버', () => Response.json({ code: 10004 }, { status: 404 }), 502],
    ['봇 토큰 오류', () => Response.json({}, { status: 401 }), 502],
    ['호출 한도', () => Response.json({}, { status: 429 }), 429],
  ])('%s → %i', async (_, reply, status) => {
    fetchMock.mockResolvedValue(reply());
    await expect(service().link(1, '123')).rejects.toMatchObject({ status });
    expect(links.update).not.toHaveBeenCalled();
  });

  it('상태 조회는 Discord 장애에도 inGuild: null로 답한다', async () => {
    links.findOneBy.mockResolvedValue({ discordId: '123', linkedAt: null });
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(service().status(1)).resolves.toMatchObject({
      linked: true,
      inGuild: null,
      dmEnabled: false,
    });
  });

  it('연동 완료의 401은 로그아웃으로 보이지 않게 400으로 바꾼다', async () => {
    const locks = {
      withLock: (_: string, run: (lock: object) => unknown) => run({}),
    } as unknown as Locks;
    const oidc = {
      finish: async () => {
        throw new UnauthorizedException();
      },
    } as unknown as OidcService;
    await expect(
      service(env, locks, oidc).finishLink(student as User, {
        code: 'c',
        state: 's',
      }),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: 'OAUTH_FAILED' },
    });
  });

  it('DM 채널을 연 뒤 멘션 없이 보낸다', async () => {
    fetchMock.mockImplementation(async () => Response.json({ id: '77' }));
    await expect(service().sendDm('123', '안녕')).resolves.toBe('SENT');
    expect(fetchMock.mock.calls).toMatchObject([
      [
        'https://discord.com/api/v10/users/@me/channels',
        { body: JSON.stringify({ recipient_id: '123' }) },
      ],
      [
        'https://discord.com/api/v10/channels/77/messages',
        {
          body: JSON.stringify({
            content: '안녕',
            allowed_mentions: { parse: [] },
          }),
        },
      ],
    ]);
  });

  it.each<[string, () => Response, unknown]>([
    [
      'DM 차단',
      () => Response.json({ code: 50007 }, { status: 403 }),
      'DM_BLOCKED',
    ],
    ['서버 오류', () => new Response('oops', { status: 500 }), 'SEND_FAILED'],
    [
      '호출 한도',
      () => Response.json({ retry_after: 90.5 }, { status: 429 }),
      { retryAfter: 90.5 },
    ],
    [
      'JSON이 아닌 호출 한도',
      () =>
        new Response('limited', {
          status: 429,
          headers: { 'retry-after': '120' },
        }),
      { retryAfter: 120 },
    ],
  ])('DM %s', async (_, reply, expected) => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ id: '77' }))
      .mockResolvedValueOnce(reply());
    await expect(service().sendDm('123', '안녕')).resolves.toEqual(expected);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('DM 연결 실패는 다시 보내지 않고, 토큰이 없으면 부르지 않는다', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(service().sendDm('123', '안녕')).resolves.toBe('SEND_FAILED');
    expect(fetchMock).toHaveBeenCalledOnce();
    await expect(
      service({ ...env, DISCORD_BOT_TOKEN: '' }).sendDm('123', '안녕'),
    ).resolves.toBe('SEND_FAILED');
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
