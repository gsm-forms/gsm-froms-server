import { checkLogic } from './logic.rules.js';
import { type SaveLogic, saveLogicSchema } from './logic.schema.js';

// 섹션 1(질문 1,2) → 섹션 2(질문 3)
const questions = [
  { id: 1, sectionId: 1 },
  { id: 2, sectionId: 1 },
  { id: 3, sectionId: 2 },
];
const sections = [1, 2];
const rule = (r: Partial<SaveLogic['rules'][number]>) =>
  ({
    id: 'r',
    sourceQuestionId: 1,
    operator: 'EQUALS',
    value: 'a',
    action: 'SHOW',
    targetId: 2,
    combine: 'AND',
    ...r,
  }) as SaveLogic['rules'][number];
const code = (rules: SaveLogic['rules']) => {
  try {
    checkLogic(rules, questions, sections);
  } catch (e) {
    return (e as { getResponse(): { code: string } }).getResponse().code;
  }
  return null;
};

describe('checkLogic', () => {
  it('SUBMIT은 targetId 없이만 받는다', () => {
    const parse = (r: object) =>
      saveLogicSchema.safeParse({ rules: [rule(r)] });
    expect(
      parse({ action: 'SUBMIT', targetId: undefined }).data?.rules[0],
    ).toMatchObject({
      targetId: null,
    });
    expect(parse({ action: 'SUBMIT', targetId: 2 }).success).toBe(false);
    expect(parse({ targetId: null }).success).toBe(false);
    expect(code([rule({ action: 'SUBMIT', targetId: null })])).toBeNull();
  });

  it('accepts forward rules', () => {
    expect(
      code([rule({}), rule({ id: 'b', action: 'GO_TO_SECTION', targetId: 2 })]),
    ).toBeNull();
  });
  it('rejects self reference', () => {
    expect(code([rule({ targetId: 1 })])).toBe('LOGIC_SELF_REFERENCE');
    expect(code([rule({ action: 'GO_TO_SECTION', targetId: 1 })])).toBe(
      'LOGIC_SELF_REFERENCE',
    );
  });
  it('rejects missing source or target', () => {
    expect(code([rule({ sourceQuestionId: 9 })])).toBe(
      'LOGIC_TARGET_NOT_FOUND',
    );
    expect(code([rule({ targetId: 9 })])).toBe('LOGIC_TARGET_NOT_FOUND');
    expect(code([rule({ action: 'GO_TO_SECTION', targetId: 9 })])).toBe(
      'LOGIC_TARGET_NOT_FOUND',
    );
  });
  it('rejects show cycles and backward jumps', () => {
    expect(
      code([
        rule({}),
        rule({ id: 'b', sourceQuestionId: 2, targetId: 3 }),
        rule({ id: 'c', sourceQuestionId: 3, targetId: 1 }),
      ]),
    ).toBe('LOGIC_CYCLE');
    expect(
      code([
        rule({ sourceQuestionId: 3, action: 'GO_TO_SECTION', targetId: 1 }),
      ]),
    ).toBe('LOGIC_CYCLE');
  });
  it('rejects duplicate rule ids', () => {
    expect(code([rule({}), rule({ targetId: 3 })])).toBe('LOGIC_DUPLICATE_ID');
  });
});
