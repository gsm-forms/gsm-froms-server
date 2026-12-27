import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { findForm } from '../forms/form-edit.js';
import type { PublishingService } from '../publishing/publishing.service.js';
import { submittedStudentIds } from '../publishing/submitted-students.js';
import { rosterState } from '../roster/roster-state.js';
import type { User } from '../users/user.entity.js';
import { ResultsService } from './results.service.js';

vi.mock('../forms/form-edit.js', () => ({ findForm: vi.fn() }));
vi.mock('../roster/roster-state.js', () => ({
  rosterState: vi.fn(),
  rosterUnverified: () => new Error('명단 미확인'),
}));
vi.mock('../publishing/target-students.js', () => ({
  targetStudents: async () => [
    { id: 1, name: '가', studentNumber: 1101, grade: 1, classNum: 1 },
    { id: 2, name: '나', studentNumber: 1102, grade: 1, classNum: 1 },
  ],
}));
vi.mock('../publishing/submitted-students.js', () => ({
  submittedStudentIds: vi.fn(),
}));
vi.mock('../discord/linked-students.js', () => ({
  linkedStudents: async () => new Map(),
}));
vi.mock('../reminders/last-dm-status.js', () => ({
  lastDmStatuses: async () => new Map(),
}));

const user = { id: 1 } as User;
const list = { page: 1, size: 20 } as never;

function setup(form: object = {}, role = 'OWNER') {
  vi.mocked(findForm)
    .mockReset()
    .mockResolvedValue({
      anonymity: 'NAMED',
      voteMode: false,
      ...form,
    } as never);
  vi.mocked(rosterState)
    .mockReset()
    .mockResolvedValue({ status: 'VERIFIED', syncedAt: new Date() } as never);
  vi.mocked(submittedStudentIds).mockReset().mockResolvedValue([1]);
  const tx = {
    find: vi.fn().mockResolvedValue([
      {
        id: 'r',
        version: 1,
        answers: [],
        submittedAt: new Date('2026-01-01'),
        respondent: { name: '가', studentNumber: 1101 },
      },
    ]),
    findBy: vi.fn().mockResolvedValue([]),
    countBy: vi.fn().mockResolvedValue(9),
  };
  const access = { require: vi.fn().mockResolvedValue(role) };
  const updateSettings = vi.fn().mockResolvedValue({
    settings: { resultVisibility: 'PUBLIC', resultPublishAt: null },
    revision: 3,
  });
  const service = new ResultsService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    access as unknown as FormAccess,
    { updateSettings } as unknown as PublishingService,
  );
  return { service, tx, access, updateSettings };
}

describe('ResultsService', () => {
  it.each([
    ['list', (s: ResultsService) => s.list(user, 7, list)],
    ['detail', (s: ResultsService) => s.detail(user, 7, 'r')],
    ['submissionStatus', (s: ResultsService) => s.submissionStatus(user, 7)],
    ['nonSubmitters', (s: ResultsService) => s.nonSubmitters(user, 7, list)],
    [
      'setVisibility',
      (s: ResultsService) =>
        s.setVisibility(user, 7, 1, { visibility: 'PUBLIC' }),
    ],
  ])('%s는 권한이 없으면 아무것도 읽지 않는다', async (_, call) => {
    const { service, tx, access, updateSettings } = setup();
    access.require.mockRejectedValue(new Error('권한 없음'));
    await expect(call(service)).rejects.toThrow('권한 없음');
    expect(tx.find).not.toHaveBeenCalled();
    expect(updateSettings).not.toHaveBeenCalled();
  });

  it('익명 폼은 응답자를 읽지도 담지도 않는다', async () => {
    const { service, tx } = setup({ anonymity: 'UNLINKED' });
    const page = await service.list(user, 7, list);
    expect(JSON.stringify(page)).not.toContain('1101');
    expect(tx.find).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ relations: { respondent: false } }),
    );
  });

  it.each([
    ['익명 폼의 반 거르기', { anonymity: 'UNLINKED' }, 'ANONYMOUS_FORM'],
    ['투표 폼의 개별 응답', { voteMode: true }, 'VOTE_FORM'],
  ])('%s는 403', async (_, form, code) => {
    const { service } = setup(form);
    await expect(
      service.list(user, 7, { page: 1, size: 20, grade: 1 } as never),
    ).rejects.toMatchObject({ response: { code } });
  });

  it('익명 폼은 반별 제출 수를 주지 않고 대상 수를 넘겨 세지 않는다', async () => {
    const { service } = setup({ anonymity: 'UNLINKED' });
    await expect(service.submissionStatus(user, 7)).resolves.toMatchObject({
      submittedCount: 2,
      classes: [{ targetCount: 2, submittedCount: null }],
    });
    expect(submittedStudentIds).not.toHaveBeenCalled();
  });

  it('미제출자는 실명 폼에서 확인된 명단으로만 준다', async () => {
    const anonymous = setup({ anonymity: 'UNLINKED' });
    await expect(
      anonymous.service.nonSubmitters(user, 7, list),
    ).rejects.toMatchObject({ response: { code: 'ANONYMOUS_FORM' } });

    const partial = setup();
    vi.mocked(rosterState).mockResolvedValue({ status: 'PARTIAL' } as never);
    await expect(partial.service.nonSubmitters(user, 7, list)).rejects.toThrow(
      '명단 미확인',
    );

    const named = setup();
    const page = await named.service.nonSubmitters(user, 7, list);
    expect(JSON.stringify(page)).toContain('"studentId":2');
    expect(JSON.stringify(page)).not.toContain('"studentId":1,');
  });
});
