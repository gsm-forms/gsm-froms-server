import type { DataSource, EntityManager } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { FormResponse } from '../responses/form-response.entity.js';
import type { User } from '../users/user.entity.js';
import { ApplicationReview } from './application-review.entity.js';
import { reviewSchema } from './applications.schema.js';
import { ApplicationsService } from './applications.service.js';

const user = { id: 1 } as User;

function setup(status?: string, found = status !== 'CANCELED') {
  const save = vi.fn();
  const tx = {
    findOne: vi.fn().mockResolvedValue(found ? { id: 'r' } : null),
    findOneBy: vi.fn().mockResolvedValue(status ? { status } : null),
    existsBy: vi.fn().mockResolvedValue(status === 'CANCELED'),
    save,
    find: vi.fn().mockResolvedValue([]), // 정원 없는 폼
  };
  const service = new ApplicationsService(
    {
      transaction: (fn: (t: EntityManager) => unknown) =>
        fn(tx as unknown as EntityManager),
    } as unknown as DataSource,
    {
      require: vi.fn().mockResolvedValue('OWNER'),
    } as unknown as FormAccess,
  );
  const review = (body: object) =>
    service.review(user, 7, 'r', reviewSchema.parse(body));
  return { review, save, tx };
}

describe('ApplicationsService.review', () => {
  it.each([undefined, null, '', '  '])(
    '사유가 %j인 반려는 REASON_REQUIRED',
    async (reason) => {
      const { review, save } = setup();
      await expect(
        review({ decision: 'REJECT', reason }),
      ).rejects.toMatchObject({ response: { code: 'REASON_REQUIRED' } });
      expect(save).not.toHaveBeenCalled();
    },
  );

  it('응답을 잠그고, 이미 반려한 신청도 새 결정으로 덮어쓴다', async () => {
    const { review, save, tx } = setup('REJECTED');
    await expect(review({ decision: 'APPROVE' })).resolves.toEqual({
      status: 'APPROVED',
    });
    expect(tx.findOne).toHaveBeenCalledWith(
      FormResponse,
      expect.objectContaining({
        where: { id: 'r', formId: 7 },
        lock: { mode: 'pessimistic_write' },
      }),
    );
    expect(save).toHaveBeenCalledWith(
      ApplicationReview,
      expect.objectContaining({
        status: 'APPROVED',
        reason: null,
        reviewedById: 1,
      }),
    );
  });

  it('취소된 신청은 409, 없는 응답은 404', async () => {
    const canceled = setup('CANCELED');
    await expect(
      canceled.review({ decision: 'APPROVE' }),
    ).rejects.toMatchObject({ response: { code: 'ALREADY_CANCELED' } });
    expect(canceled.save).not.toHaveBeenCalled();
    await expect(
      setup(undefined, false).review({ decision: 'APPROVE' }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
