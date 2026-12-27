import type { StorageDisk } from '@nestjs/storage';
import type { DataSource } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { LogicRule } from '../logic/logic-rule.entity.js';
import type { User } from '../users/user.entity.js';
import { TemplatesService } from './templates.service.js';

const user = { id: 1, objectType: 'STUDENT' } as User;
const question = { type: 'SHORT_TEXT', options: [], rows: [], order: 0 };
const rule = { operator: 'EQUALS', value: 'x', combine: 'AND' };
const template = {
  content: {
    description: null,
    settings: {},
    sections: [
      { id: 1, title: '1', order: 0 },
      { id: 2, title: '2', order: 1 },
    ],
    questions: [
      { ...question, id: 1, sectionId: 1 },
      { ...question, id: 2, sectionId: 2 },
    ],
    // 질문 id와 섹션 id가 같아도 action에 맞는 쪽으로 옮겨야 한다
    logic: [
      { ...rule, id: 'r1', sourceQuestionId: 1, action: 'SHOW', targetId: 2 },
      {
        ...rule,
        id: 'r2',
        sourceQuestionId: 1,
        action: 'GO_TO_SECTION',
        targetId: 2,
      },
    ],
  },
};

function setup(found: object | null) {
  let nextId = 100;
  const tx = {
    findOneBy: vi.fn().mockResolvedValue(found),
    create: (_: unknown, row: object) => row,
    // 저장한 순서대로: 폼 100, 섹션 101·102, 질문 103·104
    save: vi.fn(async (_: unknown, row: object) => ({ ...row, id: nextId++ })),
    insert: vi.fn(),
  };
  const service = new TemplatesService(
    {
      transaction: async (fn: (t: unknown) => unknown) => fn(tx),
      getRepository: () => ({
        find: async () => [
          { id: 1, name: '템플릿', createdAt: new Date(0), content: '비공개' },
        ],
      }),
    } as unknown as DataSource,
    {} as FormAccess,
    {} as StorageDisk,
  );
  return { service, tx };
}

describe('TemplatesService', () => {
  it('새 폼의 분기는 새 질문·섹션 id를 가리킨다', async () => {
    const { service, tx } = setup(template);
    await service.createForm(user, 5, { title: '새 폼' });
    expect(tx.insert).toHaveBeenCalledWith(FormMember, {
      formId: 100,
      userId: 1,
      role: 'OWNER',
    });
    expect(tx.insert).toHaveBeenCalledWith(LogicRule, [
      expect.objectContaining({ sourceQuestionId: 103, targetId: 104 }),
      expect.objectContaining({ sourceQuestionId: 103, targetId: 102 }),
    ]);
  });

  it('내 템플릿만 찾고, 없으면 폼을 만들지 않는다', async () => {
    const { service, tx } = setup(null);
    await expect(
      service.createForm(user, 5, { title: '새 폼' }),
    ).rejects.toMatchObject({ status: 404 });
    expect(tx.findOneBy.mock.calls[0][1]).toEqual({ id: 5, ownerId: 1 });
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('졸업·탈퇴생은 템플릿과 복제로 폼을 만들 수 없다', async () => {
    const { service, tx } = setup(template);
    const graduate = {
      id: 1,
      objectType: 'STUDENT',
      studentRole: 'GRADUATE',
    } as User;
    await expect(
      service.createForm(graduate, 5, { title: '새 폼' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(service.duplicate(graduate, 5, {})).rejects.toMatchObject({
      status: 403,
    });
    expect(tx.save).not.toHaveBeenCalled();
  });

  it('목록에는 id·이름·만든 시각만 담는다', async () => {
    await expect(setup(null).service.list(user)).resolves.toEqual([
      { id: 1, name: '템플릿', createdAt: new Date(0) },
    ]);
  });
});
