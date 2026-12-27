import type { DataSource } from 'typeorm';
import { ApplicationReview } from '../applications/application-review.entity.js';
import type { FormAccess } from '../forms/form-access.service.js';
import { Question } from '../questions/question.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import type { User } from '../users/user.entity.js';
import { CapacityService } from './capacity.service.js';
import { OptionCapacity } from './option-capacity.entity.js';

const user = { id: 1 } as User;
const dto = { capacity: 1, waitlist: false };

/** 선택지 a를 고른 응답 2개와 정원 1인 폼 */
function setup(form: object = {}, before: object | null = null) {
  const responses = ['r1', 'r2'].map((id, i) => ({
    id,
    answers: [{ questionId: 3, value: 'a' }],
    submittedAt: new Date(i),
  }));
  const rows = new Map<unknown, unknown[]>([
    [OptionCapacity, [{ questionId: 3, optionId: 'a', capacity: 1 }]],
    [Question, [{ id: 3, type: 'SINGLE_CHOICE', options: [{ id: 'a' }] }]],
    [FormResponse, responses],
  ]);
  const tx = {
    findOne: vi
      .fn()
      .mockResolvedValue({ anonymity: 'NAMED', voteMode: false, ...form }),
    findOneBy: vi.fn().mockResolvedValue(before),
    find: vi.fn(async (e: unknown) => rows.get(e) ?? []),
    findBy: vi.fn(async (e: unknown) => rows.get(e) ?? []),
    existsBy: vi.fn().mockResolvedValue(true),
    save: vi.fn(),
  };
  const access = { require: vi.fn(), requireIn: vi.fn() };
  const service = new CapacityService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    access as unknown as FormAccess,
  );
  return { service, tx, access };
}

describe('CapacityService', () => {
  it('잠근 뒤에 회수된 권한이면 정원을 저장하지 않는다', async () => {
    const tx = { findOne: vi.fn().mockResolvedValue({ id: 7 }), save: vi.fn() };
    const service = new CapacityService(
      {
        transaction: (fn: (t: unknown) => unknown) => fn(tx),
      } as unknown as DataSource,
      {
        require: vi.fn(),
        requireIn: vi.fn().mockRejectedValue(new Error('회수됨')),
      } as unknown as FormAccess,
    );
    await expect(
      service.set({ id: 1 } as User, 7, 'a', { capacity: 1, waitlist: false }),
    ).rejects.toThrow('회수됨');
    expect(tx.save).not.toHaveBeenCalled();
  });

  it.each([
    ['익명 폼', { anonymity: 'UNLINKED' }, 'ANONYMOUS_FORM'],
    ['투표 폼', { voteMode: true }, 'VOTE_FORM'],
  ])('%s에는 정원을 두지 않는다', async (_, form, code) => {
    const { service, tx } = setup(form);
    await expect(service.set(user, 7, 'a', dto)).rejects.toMatchObject({
      response: { code },
    });
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('없는 선택지는 404', async () => {
    const { service } = setup();
    await expect(service.set(user, 7, 'x', dto)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('확정된 인원보다 줄일 수 없고, 처음 설정이면 넘친 만큼 대기다', async () => {
    const first = setup();
    await expect(first.service.set(user, 7, 'a', dto)).rejects.toMatchObject({
      response: { code: 'CAPACITY_BELOW_TAKEN' },
    });
    const overflowed = setup({}, { capacity: 1 });
    await expect(
      overflowed.service.set(user, 7, 'a', dto),
    ).resolves.toMatchObject({ taken: 1, waiting: 1 });
  });

  it.each([
    ['r1', false, { status: 'CONFIRMED' }],
    ['r2', true, { status: 'REJECTED' }],
  ])('%s의 승격 확인', async (id, rejected, result) => {
    const { service, tx } = setup();
    tx.existsBy.mockImplementation(async (e: unknown) =>
      e === ApplicationReview ? rejected : true,
    );
    await expect(service.checkPromotion(user, 7, id)).resolves.toEqual(result);
  });

  it('대기 중이면 NO_CAPACITY', async () => {
    const { service, tx } = setup();
    tx.existsBy.mockImplementation(
      async (e: unknown) => e !== ApplicationReview,
    );
    await expect(service.checkPromotion(user, 7, 'r2')).rejects.toMatchObject({
      response: { code: 'NO_CAPACITY' },
    });
  });
});
