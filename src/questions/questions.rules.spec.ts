import { place } from './questions.service.js';
import { checkQuestion, withIds } from './questions.rules.js';
import type { Choice, QuestionType } from './question.entity.js';

const two = withIds([{ label: 'a' }, { label: 'b' }]);
const q = (
  type: QuestionType,
  extra: Partial<Parameters<typeof checkQuestion>[0]> = {},
) => ({ type, options: null, rows: null, validation: null, ...extra });
const codeOf = (fn: () => void) => {
  try {
    fn();
  } catch (e) {
    return (e as { getResponse(): { code: string } }).getResponse().code;
  }
  return null;
};

describe('checkQuestion', () => {
  it('accepts every type with minimal valid input', () => {
    expect(codeOf(() => checkQuestion(q('SHORT_TEXT')))).toBeNull();
    expect(codeOf(() => checkQuestion(q('DATE')))).toBeNull();
    expect(
      codeOf(() => checkQuestion(q('GRID', { options: two, rows: two }))),
    ).toBeNull();
    expect(
      codeOf(() => checkQuestion(q('RANKING', { options: two }))),
    ).toBeNull();
  });

  it('requires 2+ options for choice types and rows for GRID', () => {
    const one = withIds([{ label: 'a' }]);
    expect(codeOf(() => checkQuestion(q('DROPDOWN', { options: one })))).toBe(
      'OPTIONS_REQUIRED',
    );
    expect(codeOf(() => checkQuestion(q('GRID', { options: two })))).toBe(
      'OPTIONS_REQUIRED',
    );
  });

  it('rejects options on non-choice types and rows on non-GRID', () => {
    expect(codeOf(() => checkQuestion(q('NUMBER', { options: two })))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      codeOf(() =>
        checkQuestion(q('SINGLE_CHOICE', { options: two, rows: two })),
      ),
    ).toBe('VALIDATION_FAILED');
  });

  it('validates the validation object per type', () => {
    const v = (type: QuestionType, validation: Record<string, unknown>) =>
      codeOf(() => checkQuestion(q(type, { validation })));
    expect(v('SHORT_TEXT', { maxLength: 10 })).toBeNull();
    expect(v('SHORT_TEXT', { min: 1 })).toBe('VALIDATION_FAILED'); // 다른 유형의 키
    expect(v('DATE', { min: 1 })).toBe('VALIDATION_FAILED'); // validation 없는 유형
    expect(v('NUMBER', { min: 5, max: 1 })).toBe('VALIDATION_FAILED');
    expect(v('SCALE', { min: 1, max: 5 })).toBeNull();
    expect(v('SHORT_TEXT', { regex: '^[a-z' })).toBe('INVALID_REGEX');
    const multi = (validation: Record<string, unknown>) =>
      codeOf(() =>
        checkQuestion(q('MULTI_CHOICE', { options: two, validation })),
      );
    expect(multi({ minSelect: 2 })).toBeNull();
    expect(multi({ minSelect: 3 })).toBe('VALIDATION_FAILED');
    expect(multi({ maxSelect: 3 })).toBe('VALIDATION_FAILED');
    expect(v('SHORT_TEXT', { regex: '^\\d{4}$' })).toBeNull();
  });
});

describe('withIds', () => {
  it('keeps only ids that existed before and never repeats one', () => {
    const old: Choice[] = [{ id: 'keep', label: 'x' }];
    const out = withIds(
      [
        { id: 'keep', label: 'x' },
        { id: 'keep', label: 'dup' },
        { id: 'forged', label: 'y' },
      ],
      old,
    )!;
    expect(out[0].id).toBe('keep');
    expect(new Set(out.map((c) => c.id)).size).toBe(3);
    expect(out.map((c) => c.id)).not.toContain('forged');
  });

  it('returns null for empty input', () => {
    expect(withIds([])).toBeNull();
    expect(withIds(undefined)).toBeNull();
  });
});

describe('place', () => {
  const items = ['a', 'b', 'c'].map((name, position) => ({ name, position }));

  it('moves an existing item and renumbers from 0', () => {
    const out = place(items, items[2], 0);
    expect(out.map((i) => i.name)).toEqual(['c', 'a', 'b']);
    expect(out.map((i) => i.position)).toEqual([0, 1, 2]);
  });

  it('appends by default and clamps a too-large index', () => {
    const added = { name: 'd', position: 0 };
    expect(place(items, added).at(-1)).toBe(added);
    expect(place(items, { name: 'e', position: 0 }, 99).at(-1)?.name).toBe('e');
  });
});
