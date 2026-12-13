import type { EntityManager } from 'typeorm';
import type { User } from '../users/user.entity.js';
import type { QuestionsService } from '../questions/questions.service.js';
import { LogicRule } from './logic-rule.entity.js';
import { assertNotReferenced } from './logic.rules.js';
import { LogicService } from './logic.service.js';
import type { SaveLogic } from './logic.schema.js';

const rule = {
  id: 'r1',
  sourceQuestionId: 1,
  operator: 'EQUALS',
  value: 'a',
  action: 'SHOW',
  targetId: 2,
  combine: 'AND',
} as SaveLogic['rules'][number];

function setup(rules: SaveLogic['rules']) {
  const tx = {
    findBy: vi.fn().mockResolvedValue([
      { id: 1, sectionId: 10 },
      { id: 2, sectionId: 10 },
    ]),
    find: vi.fn().mockResolvedValue([{ id: 10 }]),
    delete: vi.fn(),
    insert: vi.fn(),
  };
  const edit = vi.fn((...a: unknown[]) =>
    (a[3] as (t: EntityManager) => unknown)(tx as unknown as EntityManager),
  );
  const service = new LogicService({ edit } as unknown as QuestionsService);
  return { tx, edit, run: () => service.save({} as User, 7, 3, { rules }) };
}

describe('LogicService.save', () => {
  it('검증에 실패하면 저장하지 않는다', async () => {
    const { tx, edit, run } = setup([
      rule,
      { ...rule, id: 'r2', targetId: 1, sourceQuestionId: 2 },
    ]);
    await expect(run()).rejects.toMatchObject({}); // r1·r2는 순환
    expect(edit).toHaveBeenCalled();
    expect(tx.insert).not.toHaveBeenCalled();
  });

  it('검증을 통과하면 교체한다', async () => {
    const { tx, run } = setup([rule]);
    await run();
    expect(tx.delete).toHaveBeenCalledWith(LogicRule, { formId: 7 });
    expect(tx.insert).toHaveBeenCalledWith(LogicRule, [
      { ...rule, formId: 7, position: 0 },
    ]);
  });
});

describe('assertNotReferenced', () => {
  const tx = (found: boolean) =>
    ({
      existsBy: vi.fn().mockResolvedValue(found),
    }) as unknown as EntityManager;

  it('참조 중이면 409 REFERENCED_BY_LOGIC', async () => {
    await expect(
      assertNotReferenced(tx(true), 7, [1], 10),
    ).rejects.toMatchObject({ response: { code: 'REFERENCED_BY_LOGIC' } });
  });
  it('참조가 없으면 통과', async () => {
    await expect(
      assertNotReferenced(tx(false), 7, [1]),
    ).resolves.toBeUndefined();
  });
  it('볼 대상이 없으면 조회하지 않는다', async () => {
    const existsBy = vi.fn();
    await assertNotReferenced({ existsBy } as unknown as EntityManager, 7, []);
    expect(existsBy).not.toHaveBeenCalled();
  });
});
