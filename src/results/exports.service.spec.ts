import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { findForm } from '../forms/form-edit.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import type { User } from '../users/user.entity.js';
import { ExportsService } from './exports.service.js';

vi.mock('../forms/form-edit.js', () => ({ findForm: vi.fn() }));

const user = { id: 1 } as User;
const csv = { format: 'CSV' as const };

function setup(form: object = {}, responses = 1) {
  vi.mocked(findForm)
    .mockReset()
    .mockResolvedValue({
      id: 7,
      anonymity: 'NAMED',
      voteMode: false,
      ...form,
    } as never);
  const rows = Array.from({ length: responses }, (_, i) => ({
    id: `r${i}`,
    version: 1,
    answers: [],
    submittedAt: new Date('2026-01-01'),
  }));
  const tx = {
    create: vi.fn((_: unknown, row: object) => row),
    findBy: vi.fn(async (e: unknown) =>
      e === FormVersion ? [{ version: 1, content: { questions: [] } }] : [],
    ),
    find: vi.fn().mockResolvedValue(rows),
    insert: vi.fn(),
  };
  const repo = {
    findOneBy: vi.fn().mockResolvedValue({
      id: 'e',
      named: true,
      format: 'CSV',
      expiresAt: new Date('9999-01-01'),
    }),
    existsBy: vi.fn().mockResolvedValue(true),
    findOneOrFail: vi.fn().mockResolvedValue({ snapshot: [['머리글']] }),
    update: vi.fn(),
  };
  const access = { require: vi.fn() };
  const service = new ExportsService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
      getRepository: () => repo,
      manager: {},
    } as unknown as DataSource,
    access as unknown as FormAccess,
  );
  return { service, tx, repo, access };
}

describe('ExportsService', () => {
  it('권한이 없으면 만들지도 내려주지도 않는다', async () => {
    const { service, tx, repo, access } = setup();
    access.require.mockRejectedValue(new Error('권한 없음'));
    await expect(service.create(user, 7, csv)).rejects.toThrow('권한 없음');
    await expect(service.file(user, 7, 'e')).rejects.toThrow('권한 없음');
    expect(tx.insert).not.toHaveBeenCalled();
    expect(repo.findOneBy).not.toHaveBeenCalled();
  });

  it.each([
    ['투표 폼', { voteMode: true }, 9],
    ['익명 비연결 폼', { anonymity: 'UNLINKED' }, 9],
    ['응답이 5개 미만인 익명 폼', { anonymity: 'ANONYMOUS_TO_CREATOR' }, 4],
  ])('%s은 내보내지 않는다', async (_, form, responses) => {
    const { service, tx } = setup(form, responses);
    await expect(service.create(user, 7, csv)).rejects.toMatchObject({
      response: { code: 'EXPORT_NOT_ALLOWED' },
    });
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('없는 질문의 열은 400', async () => {
    const { service, tx } = setup();
    await expect(
      service.create(user, 7, { ...csv, columns: [99] }),
    ).rejects.toMatchObject({ response: { code: 'VALIDATION_FAILED' } });
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('본인의 요청만 찾고, 내려받은 시각을 남긴다', async () => {
    const { service, repo } = setup();
    await expect(service.file(user, 7, 'e')).resolves.toMatchObject({
      filename: 'form-7-responses.csv',
    });
    expect(repo.findOneBy).toHaveBeenCalledWith({
      id: 'e',
      formId: 7,
      userId: 1,
    });
    expect(repo.update).toHaveBeenCalledWith('e', {
      downloadedAt: expect.any(Date),
    });
  });

  it('요청한 뒤 익명으로 바꿨으면 내려주지 않는다', async () => {
    const { service, repo } = setup({ anonymity: 'ANONYMOUS_TO_CREATOR' });
    await expect(service.file(user, 7, 'e')).rejects.toMatchObject({
      response: { code: 'EXPORT_NOT_ALLOWED' },
    });
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('만료됐거나 저장한 표가 없으면 410', async () => {
    const expired = setup();
    expired.repo.findOneBy.mockResolvedValue({ expiresAt: new Date(0) });
    await expect(expired.service.status(user, 7, 'e')).rejects.toMatchObject({
      status: 410,
    });
    const empty = setup();
    empty.repo.existsBy.mockResolvedValue(false);
    await expect(empty.service.status(user, 7, 'e')).rejects.toMatchObject({
      status: 410,
    });
  });
});
