import type { DataSource, Repository } from 'typeorm';
import { isCoverOf } from '../files/attach-files.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import type { User } from '../users/user.entity.js';
import type { FormAccess } from './form-access.service.js';
import type { FormEditor } from './form-editor.service.js';
import type { FormMember } from './form-member.entity.js';
import { FormsService } from './forms.service.js';

vi.mock('../files/attach-files.js', () => ({ isCoverOf: vi.fn() }));

const student = { id: 1, objectType: 'STUDENT', studentRole: null } as User;

function setup() {
  const tx = {
    findOne: vi.fn(),
    existsBy: vi.fn().mockResolvedValue(false),
    delete: vi.fn(),
    update: vi.fn(),
    insert: vi.fn(),
    create: vi.fn((_: unknown, row: object) => row),
    save: vi.fn(async (_: unknown, row: object) => ({ id: 7, ...row })),
  };
  const access = { require: vi.fn().mockResolvedValue('OWNER') };
  const edit = vi.fn(async (...args: unknown[]) => {
    await (args[3] as (t: unknown) => Promise<void>)(tx);
  });
  const service = new FormsService(
    {} as Repository<FormMember>,
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
    } as unknown as DataSource,
    access as unknown as FormAccess,
    { edit } as unknown as FormEditor,
  );
  return { service, tx, access };
}

describe('FormsService', () => {
  it('만든 사람을 OWNER로 넣는다', async () => {
    const { service, tx } = setup();
    await service.create(student, { title: '제목', kind: 'SURVEY' as never });
    expect(tx.insert).toHaveBeenCalledWith(expect.anything(), {
      formId: 7,
      userId: 1,
      role: 'OWNER',
    });
  });

  it.each([
    { objectType: 'TEACHER' },
    { objectType: 'STUDENT', studentRole: 'GRADUATE' },
  ])('%j는 만들 수 없다', (user) => {
    const { service, tx } = setup();
    expect(() => service.create(user as User, {} as never)).toThrow(
      expect.objectContaining({ status: 403 }),
    );
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('이 폼의 것이 아닌 표지는 연결하지 않는다', async () => {
    const { service, tx } = setup();
    vi.mocked(isCoverOf).mockResolvedValue(false);
    await expect(
      service.update(student, 7, 1, { coverFileId: 'x' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(tx.update).not.toHaveBeenCalled();
  });

  it.each([
    ['응답', FormResponse, 'HAS_RESPONSES'],
    ['처리 중인 신고', FormReport, 'HAS_REPORTS'],
  ])('%s가 있으면 삭제하지 않는다', async (_, existing, code) => {
    const { service, tx } = setup();
    tx.existsBy.mockImplementation(async (e: unknown) => e === existing);
    await expect(service.remove(student, 7)).rejects.toMatchObject({
      response: { code },
    });
    expect(tx.delete).not.toHaveBeenCalled();
  });

  it('소유자만 삭제한다', async () => {
    const { service, tx, access } = setup();
    await service.remove(student, 7);
    expect(access.require).toHaveBeenCalledWith(7, student, 'OWNER');
    expect(tx.delete).toHaveBeenCalledOnce();
  });
});
