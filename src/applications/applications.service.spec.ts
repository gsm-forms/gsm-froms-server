import type { DataSource, EntityManager } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { FormResponse } from '../responses/form-response.entity.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { User } from '../users/user.entity.js';
import { ApplicationReview } from './application-review.entity.js';
import { reviewSchema } from './applications.schema.js';
import { ApplicationsService } from './applications.service.js';

const user = { id: 1 } as User;

vi.mock('../publishing/published-titles.js', () => ({
  publishedTitles: (_: unknown, ids: number[]) =>
    Promise.resolve(new Map(ids.map((id) => [id, '신청 폼']))),
}));

function setup(
  status?: string,
  found = status !== 'CANCELED',
  reason: string | null = null,
  kind = 'APPLICATION',
) {
  const save = vi.fn();
  const notify = vi.fn();
  const tx = {
    findOne: vi
      .fn()
      .mockResolvedValue(found ? { id: 'r', respondentId: 2 } : null),
    findOneBy: vi.fn().mockResolvedValue(status ? { status, reason } : null),
    existsBy: vi.fn().mockResolvedValue(status === 'CANCELED'),
    save,
    find: vi.fn().mockResolvedValue([]), // 정원 없는 폼
  };
  const service = new ApplicationsService(
    {
      manager: { findOneBy: vi.fn().mockResolvedValue({ kind }) },
      transaction: (fn: (t: EntityManager) => unknown) =>
        fn(tx as unknown as EntityManager),
    } as unknown as DataSource,
    {
      require: vi.fn().mockResolvedValue('OWNER'),
    } as unknown as FormAccess,
    { notify } as unknown as NotificationsService,
  );
  const review = (body: object) =>
    service.review(user, 7, 'r', reviewSchema.parse(body));
  return { service, review, save, tx, notify };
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

  it('결정이 바뀔 때만 응답자에게 알린다', async () => {
    const rejected = setup('APPROVED');
    await rejected.review({ decision: 'REJECT', reason: '정원 초과' });
    expect(rejected.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 2,
        type: 'APPLICATION_REJECTED',
        link: '/forms/7/submission',
        body: "'신청 폼' 신청이 반려되었어요.\n사유: 정원 초과",
      }),
    );
    const again = setup('APPROVED');
    await again.review({ decision: 'APPROVE' });
    expect(again.notify).not.toHaveBeenCalled();
  });

  it('반려 사유가 바뀌면 다시 알리고, 같으면 알리지 않는다', async () => {
    const same = setup('REJECTED', true, '정원 초과');
    await same.review({ decision: 'REJECT', reason: '정원 초과' });
    expect(same.notify).not.toHaveBeenCalled();
    const changed = setup('REJECTED', true, '정원 초과');
    await changed.review({ decision: 'REJECT', reason: '서류 누락' });
    expect(changed.notify).toHaveBeenCalledOnce();
  });

  it('비연결 익명 응답은 알리지 않는다', async () => {
    const { review, notify, tx } = setup();
    tx.findOne.mockResolvedValue({ id: 'r', respondentId: null });
    await review({ decision: 'APPROVE' });
    expect(notify).not.toHaveBeenCalled();
  });

  it('설문 폼은 목록도 검토도 NOT_APPLICATION_FORM', async () => {
    const { service, review, save, tx, notify } = setup(
      undefined,
      true,
      null,
      'SURVEY',
    );
    const error = { response: { code: 'NOT_APPLICATION_FORM' } };
    await expect(review({ decision: 'APPROVE' })).rejects.toMatchObject(error);
    expect(save).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    tx.findOneBy.mockResolvedValue({ kind: 'SURVEY', voteMode: false });
    await expect(
      service.list(user, 7, { page: 1, size: 20 }),
    ).rejects.toMatchObject(error);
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
