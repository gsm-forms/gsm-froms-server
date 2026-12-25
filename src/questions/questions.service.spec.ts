import type { DataSource, EntityManager } from 'typeorm';
import type { User } from '../users/user.entity.js';
import type { FormAccess } from '../forms/form-access.service.js';
import { FormEditor } from '../forms/form-editor.service.js';
import { LogicRule } from '../logic/logic-rule.entity.js';
import { FormSection } from './form-section.entity.js';
import { Question } from './question.entity.js';
import { compact } from './questions.rules.js';
import { QuestionsService } from './questions.service.js';

const user = { id: 1 } as User;
const q = (id: number, sectionId: number, position: number) =>
  ({ id, sectionId, position }) as Question;

function setup(
  form: { status: string; revision: number } | null,
  all: Question[] = [],
  rules: Partial<LogicRule>[] = [],
) {
  const findOne = vi.fn().mockResolvedValue(form && { id: 7, ...form });
  const save = vi.fn();
  const update = vi.fn();
  const tx = {
    findOne,
    findBy: vi.fn((entity: unknown) =>
      Promise.resolve(
        entity === Question
          ? all
          : entity === LogicRule
            ? rules
            : [{ id: 10 }, { id: 11 }],
      ),
    ),
    // 섹션은 폼 순서대로 10 → 11
    find: vi.fn((entity: unknown) =>
      Promise.resolve(entity === FormSection ? [{ id: 10 }, { id: 11 }] : []),
    ),
    save,
    update,
  } as unknown as EntityManager;
  const access = {
    require: vi.fn().mockResolvedValue('OWNER'),
    requireIn: vi.fn().mockResolvedValue('OWNER'),
  };
  const service = new QuestionsService(
    new FormEditor(
      {
        transaction: (fn: (t: EntityManager) => unknown) => fn(tx),
      } as unknown as DataSource,
      access as unknown as FormAccess,
    ),
  );
  return { findOne, save, update, access, service, tx };
}

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    const r = (e as { getResponse(): { code?: string } }).getResponse();
    return r.code ?? 'NO_CODE';
  }
  return null;
};

describe('FormEditor.edit rules', () => {
  const items = [{ questionId: 1, sectionId: 10, order: 0 }];

  it('asks for If-Match (428) only after the role check', async () => {
    const { service, access, findOne } = setup({
      status: 'DRAFT',
      revision: 3,
    });
    expect(
      await codeOf(service.reorderQuestions(user, 7, null, { items })),
    ).toBe('PRECONDITION_REQUIRED');
    expect(access.require).toHaveBeenCalledWith(7, user, 'OWNER', 'EDITOR');
    expect(findOne).not.toHaveBeenCalled();
  });

  it('409 PUBLISHED_IMMUTABLE when the form is not a draft', async () => {
    const { service } = setup({ status: 'PUBLISHED', revision: 3 });
    expect(await codeOf(service.reorderQuestions(user, 7, 3, { items }))).toBe(
      'PUBLISHED_IMMUTABLE',
    );
  });

  it('409 REVISION_CONFLICT on a stale If-Match even if the ids match', async () => {
    const { service, save } = setup({ status: 'DRAFT', revision: 4 }, [
      q(1, 10, 0),
    ]);
    expect(await codeOf(service.reorderQuestions(user, 7, 3, { items }))).toBe(
      'REVISION_CONFLICT',
    );
    expect(save).not.toHaveBeenCalled();
  });
});

describe('QuestionsService.reorderQuestions', () => {
  it('moves questions across sections and renumbers each section', async () => {
    const all = [q(1, 10, 0), q(2, 10, 1), q(3, 11, 0)];
    const { service, update } = setup({ status: 'DRAFT', revision: 3 }, all);
    const out = await service.reorderQuestions(user, 7, 3, {
      items: [
        { questionId: 1, sectionId: 11, order: 1 },
        { questionId: 2, sectionId: 10, order: 0 },
        { questionId: 3, sectionId: 11, order: 0 },
      ],
    });
    expect(out.revision).toBe(4);
    expect(
      all.map(({ id, sectionId, position }) => [id, sectionId, position]),
    ).toEqual([
      [1, 11, 1],
      [2, 10, 0],
      [3, 11, 0],
    ]);
    expect(update).toHaveBeenCalled();
  });

  it('409 when the list misses, repeats or invents a question', async () => {
    const all = [q(1, 10, 0), q(2, 10, 1)];
    for (const ids of [[1], [1, 1], [1, 9]]) {
      const { service } = setup({ status: 'DRAFT', revision: 3 }, all);
      const items = ids.map((questionId, order) => ({
        questionId,
        sectionId: 10,
        order,
      }));
      expect(
        await codeOf(service.reorderQuestions(user, 7, 3, { items })),
      ).toBe('REVISION_CONFLICT');
    }
  });

  it('400 when a stored jump would point at its own section after the move', async () => {
    const all = [q(1, 10, 0), q(2, 11, 0)];
    const jump = {
      id: 'r',
      sourceQuestionId: 1,
      action: 'GO_TO_SECTION' as const,
      targetId: 11,
    };
    const { service, update } = setup({ status: 'DRAFT', revision: 3 }, all, [
      jump,
    ]);
    const items = [
      { questionId: 1, sectionId: 11, order: 0 },
      { questionId: 2, sectionId: 11, order: 1 },
    ];
    expect(await codeOf(service.reorderQuestions(user, 7, 3, { items }))).toBe(
      'LOGIC_SELF_REFERENCE',
    );
    expect(update).not.toHaveBeenCalled(); // 트랜잭션이 롤백되고 revision도 그대로
  });

  it('404 for a section of another form', async () => {
    const { service } = setup({ status: 'DRAFT', revision: 3 }, [q(1, 10, 0)]);
    const items = [{ questionId: 1, sectionId: 99, order: 0 }];
    expect(await codeOf(service.reorderQuestions(user, 7, 3, { items }))).toBe(
      'NO_CODE', // NotFoundException은 상태 코드로 NOT_FOUND가 된다
    );
  });
});

describe('QuestionsService.updateSection', () => {
  it('saves a moved section once, at the requested position', async () => {
    const row = (id: number, position: number) => ({
      id,
      position,
      title: 't',
    });
    const stored = [row(1, 0), row(2, 1), row(3, 2)];
    // findOneBy와 find는 같은 행을 서로 다른 객체로 돌려준다
    const { service, save, tx } = setup({ status: 'DRAFT', revision: 3 });
    tx.findOneBy = vi.fn().mockResolvedValue({ ...stored[2] });
    tx.find = vi.fn().mockResolvedValue(stored.map((s) => ({ ...s })));
    await service.updateSection(user, 7, 3, 3, { order: 0 });
    const saved = save.mock.calls[0][1] as { id: number; position: number }[];
    expect(saved.map((s) => [s.id, s.position])).toEqual([
      [3, 0],
      [1, 1],
      [2, 2],
    ]);
  });
});

describe('QuestionsService.updateSection logic', () => {
  it('400 LOGIC_CYCLE when moving a section turns a stored jump backward', async () => {
    const { service, tx } = setup(
      { status: 'DRAFT', revision: 3 },
      [q(1, 10, 0)],
      [{ id: 'r', sourceQuestionId: 1, action: 'GO_TO_SECTION', targetId: 11 }],
    );
    const s10 = { id: 10, position: 0, title: 't' };
    const s11 = { id: 11, position: 1, title: 't' };
    tx.findOneBy = vi.fn().mockResolvedValue({ ...s11 });
    // 옮긴 뒤 순서: 11 → 10
    tx.find = vi
      .fn()
      .mockResolvedValueOnce([{ ...s10 }, { ...s11 }])
      .mockResolvedValueOnce([{ id: 11 }, { id: 10 }]);
    expect(
      await codeOf(service.updateSection(user, 7, 11, 3, { order: 0 })),
    ).toBe('LOGIC_CYCLE');
  });
});

describe('QuestionsService deletes', () => {
  it('require a fresh If-Match for both section and question', async () => {
    const { service } = setup({ status: 'DRAFT', revision: 4 });
    expect(await codeOf(service.deleteSection(user, 7, 1, null))).toBe(
      'PRECONDITION_REQUIRED',
    );
    expect(await codeOf(service.deleteSection(user, 7, 1, 3))).toBe(
      'REVISION_CONFLICT',
    );
    expect(await codeOf(service.deleteQuestion(user, 7, 1, null))).toBe(
      'PRECONDITION_REQUIRED',
    );
    expect(await codeOf(service.deleteQuestion(user, 7, 1, 3))).toBe(
      'REVISION_CONFLICT',
    );
  });
});

describe('compact', () => {
  it('closes the gap left by a delete', () => {
    const out = compact([{ position: 0 }, { position: 2 }, { position: 5 }]);
    expect(out.map((s) => s.position)).toEqual([0, 1, 2]);
  });
});
