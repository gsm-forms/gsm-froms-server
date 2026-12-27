import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { loadSeats } from '../capacity/seats.js';
import type { Env } from '../config/env.schema.js';
import type { FormAccess } from '../forms/form-access.service.js';
import { loadContent } from '../forms/form-content.js';
import { lockForm } from '../forms/form-edit.js';
import { Form } from '../forms/form.entity.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { RosterSync } from '../roster/roster-sync.entity.js';
import type { User } from '../users/user.entity.js';
import { FormVersion } from './form-version.entity.js';
import { PublishingService } from './publishing.service.js';

vi.mock('../capacity/seats.js', () => ({ loadSeats: vi.fn() }));
vi.mock('../forms/form-content.js', () => ({ loadContent: vi.fn() }));
vi.mock('../forms/form-edit.js', async (original) => ({
  ...(await original<typeof import('../forms/form-edit.js')>()),
  lockForm: vi.fn(),
}));

const user = { id: 1 } as User;
const later = new Date('9999-01-01');

function setup(form: object = {}, role = 'OWNER') {
  const current = {
    id: 7,
    title: '제목',
    description: null,
    status: 'DRAFT',
    openAt: null,
    closeAt: null,
    editUntil: null,
    revision: 1,
    anonymity: 'NAMED',
    voteMode: false,
    resultVisibility: 'PRIVATE',
    ...form,
  } as unknown as Form;
  vi.mocked(lockForm).mockReset().mockResolvedValue(current);
  vi.mocked(loadSeats).mockReset().mockResolvedValue([]);
  vi.mocked(loadContent)
    .mockReset()
    .mockResolvedValue({ sections: [], questions: [{}], rules: [] } as never);
  const tx = {
    findOne: vi.fn().mockResolvedValue(null),
    existsBy: vi.fn().mockResolvedValue(false),
    find: vi.fn().mockResolvedValue([]),
    save: vi.fn(),
    update: vi.fn(),
  };
  const access = {
    require: vi.fn().mockResolvedValue(role),
    requireIn: vi.fn(),
  };
  const service = new PublishingService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    access as unknown as FormAccess,
    {} as ConfigService<Env, true>,
  );
  return { service, tx, access };
}

describe('PublishingService.changeStatus', () => {
  it('게시하면 첫 버전을 발행하고, 내용이 같으면 다시 발행하지 않는다', async () => {
    const first = setup();
    await expect(
      first.service.changeStatus(user, 7, { action: 'PUBLISH' }),
    ).resolves.toEqual({ status: 'PUBLISHED', version: 1 });
    const [, saved] = first.tx.save.mock.calls[0];

    const again = setup({ status: 'SCHEDULED' });
    again.tx.findOne.mockResolvedValue(saved);
    await expect(
      again.service.changeStatus(user, 7, { action: 'PUBLISH' }),
    ).resolves.toEqual({ status: 'PUBLISHED', version: 1 });
    expect(again.tx.save).not.toHaveBeenCalled();
  });

  it('신고로 정지한 폼은 다시 열지 않는다', async () => {
    const { service, tx } = setup({ status: 'PAUSED' });
    tx.existsBy.mockImplementation(async (e: unknown) => e === FormReport);
    await expect(
      service.changeStatus(user, 7, { action: 'RESUME' }),
    ).rejects.toMatchObject({ response: { code: 'FORM_SUSPENDED' } });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('질문이 없으면 게시하지 않는다', async () => {
    const { service, tx } = setup();
    vi.mocked(loadContent).mockResolvedValue({
      sections: [],
      questions: [],
      rules: [],
    } as never);
    await expect(
      service.changeStatus(user, 7, { action: 'PUBLISH' }),
    ).rejects.toMatchObject({ response: { code: 'VALIDATION_FAILED' } });
    expect(tx.save).not.toHaveBeenCalled();
  });
});

describe('PublishingService.updateSettings', () => {
  it.each([
    ['결과 공개 설정', {}, { resultVisibility: 'PUBLIC' as const }],
    [
      '게시한 폼의 마감 앞당기기',
      { status: 'PUBLISHED', closeAt: later },
      { closeAt: new Date('9998-01-01') },
    ],
  ])('편집자는 %s를 할 수 없다', async (_, form, dto) => {
    const { service, tx } = setup(form, 'EDITOR');
    await expect(service.updateSettings(user, 7, 1, dto)).rejects.toMatchObject(
      { status: 403 },
    );
    expect(tx.update).not.toHaveBeenCalled();
  });

  it.each([
    ['투표 모드 변경', {}, { voteMode: true }, FormVersion, 'VOTE_MODE_LOCKED'],
    [
      '응답 뒤 비연결 익명',
      {},
      { anonymity: 'UNLINKED' as const },
      FormResponse,
      'ANONYMITY_LOCKED',
    ],
    ['지난 revision', { revision: 2 }, {}, null, 'REVISION_CONFLICT'],
  ])('%s은 409', async (_, form, dto, existing, code) => {
    const { service, tx } = setup(form);
    tx.existsBy.mockImplementation(async (e: unknown) => e === existing);
    await expect(service.updateSettings(user, 7, 1, dto)).rejects.toMatchObject(
      { response: { code } },
    );
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('정원이 있는 폼은 익명으로 바꿀 수 없다', async () => {
    const { service } = setup();
    vi.mocked(loadSeats).mockResolvedValue([{}] as never);
    await expect(
      service.updateSettings(user, 7, 1, { anonymity: 'UNLINKED' }),
    ).rejects.toMatchObject({ response: { code: 'ANONYMITY_LOCKED' } });
  });

  it('지난 마감은 확정하고 revision을 올린다', async () => {
    const { service, tx } = setup({
      status: 'PUBLISHED',
      closeAt: new Date(0),
    });
    await expect(
      service.updateSettings(user, 7, 1, { closeAt: later }),
    ).resolves.toMatchObject({ revision: 2 });
    expect(tx.update).toHaveBeenCalledWith(
      Form,
      7,
      expect.objectContaining({ status: 'CLOSED', closedAt: new Date(0) }),
    );
  });
});

describe('PublishingService 응답 대상', () => {
  const custom = { type: 'CUSTOM' as const, studentIds: [1, 2] };

  it('명단을 받은 적이 없으면 409', async () => {
    const { service, tx } = setup();
    await expect(service.setAudience(user, 7, custom)).rejects.toMatchObject({
      status: 409,
    });
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('명단에 없는 학생이 있으면 저장하지 않는다', async () => {
    const { service, tx } = setup();
    tx.existsBy.mockImplementation(async (e: unknown) => e === RosterSync);
    tx.find.mockResolvedValue([{ id: 1 }]);
    await expect(service.setAudience(user, 7, custom)).rejects.toMatchObject({
      response: { code: 'VALIDATION_FAILED' },
    });
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('잠근 뒤에 회수된 권한이면 저장하지 않는다', async () => {
    const { service, tx, access } = setup();
    access.requireIn.mockRejectedValue(new Error('회수됨'));
    await expect(service.setAudience(user, 7, custom)).rejects.toThrow(
      '회수됨',
    );
    expect(tx.save).not.toHaveBeenCalled();
  });
});
