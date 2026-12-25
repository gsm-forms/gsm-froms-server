import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import type { ResponsesService } from '../responses/responses.service.js';
import type { User } from '../users/user.entity.js';
import { VotesService } from './votes.service.js';

const user = { id: 1 } as User;
const content = (...ids: string[]) => ({
  sections: [{ id: 1 }],
  logic: [],
  questions: [
    {
      id: 3,
      sectionId: 1,
      type: 'SINGLE_CHOICE',
      required: true,
      options: ids.map((id) => ({ id, label: id })),
      rows: [],
      validation: null,
    },
  ],
});

/** existing: existsBy가 true를 줄 엔티티 */
function setup(form: object, existing: unknown[] = []) {
  const rows = new Map<unknown, unknown[]>([
    // a는 다시 게시하며 지운 선택지
    [
      FormVersion,
      [{ content: content('b', 'c') }, { content: content('a', 'b') }],
    ],
    [
      FormResponse,
      ['a', 'b', 'b'].map((value) => ({ answers: [{ questionId: 3, value }] })),
    ],
  ]);
  const tx = {
    findOne: vi.fn().mockResolvedValue(form),
    findOneBy: vi.fn().mockResolvedValue(form),
    find: vi.fn(async (entity: unknown) => rows.get(entity) ?? []),
    existsBy: vi.fn(async (entity: unknown) => existing.includes(entity)),
    insert: vi.fn(),
    delete: vi.fn(),
  };
  const service = new VotesService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    { requireIn: vi.fn() } as unknown as FormAccess,
    {
      open: async () => ({ content: content('a', 'b'), version: 2 }),
    } as unknown as ResponsesService,
  );
  return { service, tx };
}

describe('VotesService.vote', () => {
  it('응답자를 남기지 않고 저장한다', async () => {
    const { service, tx } = setup({ voteMode: true });
    await service.vote(user, 7, { optionIds: ['a'] });
    const saved = tx.insert.mock.calls.find(([e]) => e === FormResponse)![1];
    expect(saved).toMatchObject({
      respondentId: null,
      version: 2,
      answers: [{ questionId: 3, value: 'a' }],
    });
    expect(JSON.stringify(saved)).not.toContain('userId');
  });

  it.each([
    ['투표 폼이 아니면', { voteMode: false }, [], 'NOT_VOTE_FORM'],
    [
      '이미 냈으면',
      { voteMode: true },
      [FormSubmission],
      'VOTE_LIMIT_EXCEEDED',
    ],
  ])('%s 저장하지 않는다', async (_, form, existing, code) => {
    const { service, tx } = setup(form, existing);
    await expect(
      service.vote(user, 7, { optionIds: ['a'] }),
    ).rejects.toMatchObject({ response: { code } });
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('동시에 낸 투표의 중복 저장도 이미 투표한 것으로 알린다', async () => {
    const { service, tx } = setup({ voteMode: true });
    tx.insert.mockRejectedValue({ driverError: { code: 'ER_DUP_ENTRY' } });
    await expect(
      service.vote(user, 7, { optionIds: ['a'] }),
    ).rejects.toMatchObject({ response: { code: 'VOTE_LIMIT_EXCEEDED' } });
  });
});

describe('VotesService.result', () => {
  const closed = { voteMode: true, status: 'CLOSED' };

  it('다시 게시하며 지운 선택지의 표도 센다', async () => {
    const { service } = setup(closed, [FormMember]);
    const result = await service.result(user, 7);
    expect(result).toHaveLength(3);
    expect(result).toEqual(
      expect.arrayContaining([
        { optionId: 'a', count: 1 },
        { optionId: 'b', count: 2 },
        { optionId: 'c', count: 0 },
      ]),
    );
  });

  it.each([
    ['마감 전', { ...closed, status: 'PUBLISHED' }, [FormMember]],
    [
      '공개 시각 전',
      { ...closed, resultPublishAt: new Date('9999-01-01') },
      [FormMember],
    ],
    ['신고로 정지됨', closed, [FormMember, FormReport]],
  ])('%s이면 403', async (_, form, existing) => {
    const { service } = setup(form, existing);
    await expect(service.result(user, 7)).rejects.toMatchObject({
      response: { code: 'RESULT_NOT_PUBLIC' },
    });
  });
});
