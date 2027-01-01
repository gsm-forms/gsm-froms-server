import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { ApplicationReview } from '../applications/application-review.entity.js';
import { assertSeats } from '../capacity/seats.js';
import type { Env } from '../config/env.schema.js';
import type { Form } from '../forms/form.entity.js';
import { openForm } from '../publishing/open-form.js';
import { isTargeted } from '../publishing/targeted.js';
import type { User } from '../users/user.entity.js';
import { CanceledResponse } from './canceled-response.entity.js';
import { FormResponse } from './form-response.entity.js';
import { FormSubmission } from './form-submission.entity.js';
import { ResponsesService } from './responses.service.js';
import { lockForSubmission } from './submission-lock.js';

vi.mock('../publishing/open-form.js', () => ({ openForm: vi.fn() }));
vi.mock('../publishing/targeted.js', () => ({ isTargeted: vi.fn() }));
vi.mock('./submission-lock.js', () => ({ lockForSubmission: vi.fn() }));
vi.mock('../capacity/seats.js', () => ({
  assertSeats: vi.fn(),
  loadSeats: vi.fn().mockResolvedValue([]),
  lockCapacities: vi.fn(),
  seatOf: vi.fn(),
}));

const user = { id: 1 } as User;
const content = {
  sections: [{ id: 1 }],
  logic: [],
  questions: [
    {
      id: 3,
      sectionId: 1,
      type: 'SHORT_TEXT',
      required: true,
      options: [],
      rows: [],
      validation: null,
    },
  ],
};
const answers = [{ questionId: 3, value: '답' }];
const dto = { version: 2, answers };

function setup(form: Partial<Form> = {}) {
  const current = {
    voteMode: false,
    anonymity: 'NAMED',
    status: 'PUBLISHED',
    openAt: null,
    closeAt: null,
    allowEdit: true,
    editUntil: null,
    ...form,
  } as Form;
  vi.mocked(lockForSubmission).mockReset().mockResolvedValue(current);
  vi.mocked(openForm)
    .mockReset()
    .mockResolvedValue({ content, version: 2 } as never);
  vi.mocked(isTargeted).mockReset().mockResolvedValue(true);
  vi.mocked(assertSeats).mockReset();
  const mine = {
    id: 'r',
    version: 2,
    answers,
    submittedAt: new Date('2026-01-01'),
  };
  const getOne = vi.fn().mockResolvedValue(mine);
  const query = { addSelect: () => query, where: () => query, getOne };
  const tx = {
    existsBy: vi.fn().mockResolvedValue(false),
    findOne: vi.fn().mockResolvedValue(null),
    create: vi.fn((_: unknown, row: object) => row),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    createQueryBuilder: () => query,
  };
  const findOneBy = vi.fn().mockResolvedValue(null);
  const service = new ResponsesService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
      getRepository: () => ({ findOneBy }),
      manager: {},
    } as unknown as DataSource,
    {} as ConfigService<Env, true>,
  );
  return { service, tx, findOneBy, getOne, mine };
}

describe('ResponsesService.submit', () => {
  it.each([
    ['NAMED', 1],
    ['UNLINKED', null],
  ] as const)('%s 폼의 응답자는 %s', async (anonymity, respondentId) => {
    const { service, tx } = setup({ anonymity });
    await service.submit(user, 7, 'key', dto);
    expect(tx.insert).toHaveBeenCalledWith(
      FormResponse,
      expect.objectContaining({ respondentId, answers }),
    );
  });

  it('같은 키의 재시도는 저장 없이 처음 결과를, 다른 내용이면 409를 준다', async () => {
    const first = setup();
    await first.service.submit(user, 7, 'key', dto);
    const saved = first.tx.insert.mock.calls.find(
      ([e]) => e === FormResponse,
    )![1] as { id: string };

    const retry = setup();
    retry.findOneBy.mockResolvedValue(saved);
    await expect(
      retry.service.submit(user, 7, 'KEY', dto),
    ).resolves.toMatchObject({ responseId: saved.id });
    await expect(
      retry.service.submit(user, 7, 'key', { ...dto, version: 1 }),
    ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    expect(retry.tx.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['취소한 제출', CanceledResponse, {}, dto, 'RESPONSE_CANCELED'],
    ['이미 제출', FormSubmission, {}, dto, 'ALREADY_SUBMITTED'],
    ['투표 폼', null, { voteMode: true }, dto, 'VOTE_FORM'],
    ['지난 버전', null, {}, { ...dto, version: 1 }, 'VERSION_CONFLICT'],
  ])('%s은 저장하지 않는다', async (_, existing, form, body, code) => {
    const { service, tx } = setup(form);
    tx.existsBy.mockImplementation(async (e: unknown) => e === existing);
    await expect(service.submit(user, 7, 'key', body)).rejects.toMatchObject({
      response: { code },
    });
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('동시 제출의 중복 저장은 ALREADY_SUBMITTED', async () => {
    const { service, tx } = setup();
    tx.insert.mockRejectedValue({ driverError: { code: 'ER_DUP_ENTRY' } });
    await expect(service.submit(user, 7, 'key', dto)).rejects.toMatchObject({
      response: { code: 'ALREADY_SUBMITTED' },
    });
  });
});

describe('ResponsesService.edit', () => {
  it('답이 바뀔 때만 승인을 되돌린다', async () => {
    const same = setup();
    await same.service.edit(user, 7, { answers });
    expect(same.tx.delete).not.toHaveBeenCalled();

    const changed = setup();
    await changed.service.edit(user, 7, {
      answers: [{ questionId: 3, value: '새 답' }],
    });
    expect(changed.tx.delete).toHaveBeenCalledWith(ApplicationReview, {
      responseId: 'r',
      status: 'APPROVED',
    });
  });

  it.each([{ allowEdit: false }, { editUntil: new Date('2000-01-01') }])(
    '%j이면 고치지 않는다',
    async (form) => {
      const { service, tx } = setup(form);
      await expect(service.edit(user, 7, { answers })).rejects.toMatchObject({
        response: { code: 'EDIT_NOT_ALLOWED' },
      });
      expect(tx.update).not.toHaveBeenCalled();
    },
  );
});

describe('ResponsesService.cancel', () => {
  it('취소 기록을 남기고 응답과 제출을 지운다', async () => {
    const { service, tx } = setup({ allowEdit: false });
    await service.cancel(user, 7);
    expect(tx.insert).toHaveBeenCalledWith(
      CanceledResponse,
      expect.objectContaining({ id: 'r', respondentId: 1, review: null }),
    );
    expect(tx.delete).toHaveBeenCalledWith(FormResponse, { id: 'r' });
    expect(tx.delete).toHaveBeenCalledWith(FormSubmission, {
      formId: 7,
      userId: 1,
    });
  });

  it('마감했으면 취소할 수 없다', async () => {
    const { service, tx } = setup({ status: 'CLOSED' });
    await expect(service.cancel(user, 7)).rejects.toMatchObject({
      status: 410,
    });
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it('응답 대상이 아니게 됐으면 지우지 않는다', async () => {
    const { service, tx } = setup();
    vi.mocked(isTargeted).mockResolvedValue(false);
    await expect(service.cancel(user, 7)).rejects.toMatchObject({
      response: { code: 'NOT_ELIGIBLE' },
    });
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it.each([
    [true, 403],
    [false, 404],
  ])('응답을 못 찾으면 제출 여부(%s)로 %i', async (submitted, status) => {
    const { service, tx, getOne } = setup();
    getOne.mockResolvedValue(null);
    tx.existsBy.mockResolvedValue(submitted);
    await expect(service.cancel(user, 7)).rejects.toMatchObject({ status });
    expect(tx.delete).not.toHaveBeenCalled();
  });
});
