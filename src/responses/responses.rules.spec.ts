import type { HttpException } from '@nestjs/common';
import type { VersionContent } from '../publishing/form-version.entity.js';
import type { Answer } from './form-response.entity.js';
import {
  assertEditable,
  checkAnswers,
  pushHistory,
} from './responses.rules.js';

type Question = VersionContent['questions'][number];

const question = (id: number, patch: Partial<Question> = {}): Question => ({
  id,
  sectionId: 1,
  type: 'SHORT_TEXT',
  title: `q${id}`,
  description: null,
  required: true,
  options: [],
  rows: [],
  validation: null,
  order: id,
  ...patch,
});
const content = (
  questions: Question[],
  logic: VersionContent['logic'] = [],
): VersionContent => ({
  title: 't',
  description: null,
  sections: [1, 2, 3].map((id) => ({
    id,
    title: 's',
    description: null,
    order: id,
  })),
  questions,
  logic,
});
const options = [
  { id: 'a', label: 'A' },
  { id: 'b', label: 'B' },
];
const failed = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    const body = (error as HttpException).getResponse() as {
      details: { field: string }[];
    };
    return body.details.map((d) => d.field);
  }
  return [];
};

describe('checkAnswers', () => {
  it('필수, 모르는 질문, 중복 답을 거절한다', () => {
    const form = content([question(1), question(2, { required: false })]);
    expect(failed(() => checkAnswers(form, []))).toEqual(['answers.1']);
    const bad = [
      { questionId: 1, value: 'x' },
      { questionId: 1, value: 'y' },
      { questionId: 9, value: 'x' },
    ];
    expect(failed(() => checkAnswers(form, bad))).toEqual([
      'answers.1',
      'answers.9',
    ]);
  });

  it('SHOW와 GO_TO_SECTION으로 숨은 질문은 필수가 아니고 답도 버린다', () => {
    const rule = {
      operator: 'EQUALS' as const,
      value: 'a',
      sourceQuestionId: 1,
      combine: 'AND' as const,
    };
    const form = content(
      [
        question(1, { type: 'SINGLE_CHOICE', options }),
        question(2),
        question(3, { sectionId: 2 }),
        question(4, { sectionId: 3 }),
      ],
      [
        { ...rule, id: 'r1', action: 'SHOW', targetId: 2 },
        { ...rule, id: 'r2', action: 'GO_TO_SECTION', targetId: 3 },
      ],
    );
    const picked = (value: string) => [
      { questionId: 1, value },
      { questionId: 3, value: '건너뜀' },
      { questionId: 4, value: 'x' },
    ];
    // a: 2번이 보이고(필수) 2섹션은 건너뛴다
    expect(failed(() => checkAnswers(form, picked('a')))).toEqual([
      'answers.2',
    ]);
    // b: 2번은 숨고 3번이 보인다
    expect(checkAnswers(form, picked('b')).map((a) => a.questionId)).toEqual([
      1, 3, 4,
    ]);
  });

  it('SUBMIT이면 뒤 섹션을 모두 건너뛰고, 다른 섹션의 SUBMIT 규칙과는 따로 본다', () => {
    const rule = {
      operator: 'EQUALS' as const,
      value: 'a',
      action: 'SUBMIT' as const,
      targetId: null,
      combine: 'AND' as const,
    };
    const choice = { type: 'SINGLE_CHOICE' as const, options };
    const form = content(
      [
        question(1, choice),
        question(2),
        question(3, { ...choice, sectionId: 2 }),
        question(4, { sectionId: 3 }),
      ],
      [
        { ...rule, id: 'r1', sourceQuestionId: 1 },
        { ...rule, id: 'r2', sourceQuestionId: 3 },
      ],
    );
    const answer = (first: string, third: string) => [
      { questionId: 1, value: first },
      { questionId: 2, value: 'x' },
      { questionId: 3, value: third },
    ];
    // 1번에서 끝내도 같은 섹션의 2번은 남는다
    expect(
      checkAnswers(form, answer('a', 'b')).map((a) => a.questionId),
    ).toEqual([1, 2]);
    expect(
      checkAnswers(form, answer('b', 'a')).map((a) => a.questionId),
    ).toEqual([1, 2, 3]);
    expect(failed(() => checkAnswers(form, answer('b', 'b')))).toEqual([
      'answers.4',
    ]);
  });

  it('이동 규칙은 combine으로 묶지 않고, 같은 섹션에서 먼저 맞는 규칙을 따른다', () => {
    const rule = {
      operator: 'EQUALS' as const,
      action: 'GO_TO_SECTION' as const,
      sourceQuestionId: 1,
      combine: 'AND' as const,
    };
    const questions = [
      question(1, { type: 'SINGLE_CHOICE', options }),
      question(2, { sectionId: 2 }),
      question(3, { sectionId: 3 }),
    ];
    const same = content(questions, [
      { ...rule, id: 'r1', value: 'a', targetId: 3 },
      { ...rule, id: 'r2', value: 'b', targetId: 3 },
    ]);
    for (const value of ['a', 'b']) {
      const answers = [
        { questionId: 1, value },
        { questionId: 3, value: 'x' },
      ];
      expect(checkAnswers(same, answers)).toHaveLength(2);
    }
    const first = content(questions, [
      { ...rule, id: 'r1', value: 'a', targetId: 2 },
      { ...rule, id: 'r2', value: 'a', targetId: 3 },
    ]);
    expect(
      failed(() => checkAnswers(first, [{ questionId: 1, value: 'a' }])),
    ).toEqual(['answers.2', 'answers.3']);
  });

  it.each<[VersionContent['logic'][number]['operator'], string[], string[]]>([
    ['NOT_EQUALS', ['a'], []],
    ['CONTAINS', ['a', 'b'], ['a']],
  ])('%s %o 조건은 답이 %o여도 참이다', (operator, value, picked) => {
    const form = content(
      [
        question(1, { type: 'MULTI_CHOICE', options, required: false }),
        question(2),
      ],
      [
        {
          id: 'r',
          sourceQuestionId: 1,
          operator,
          value,
          action: 'SHOW',
          targetId: 2,
          combine: 'AND',
        },
      ],
    );
    expect(
      failed(() => checkAnswers(form, [{ questionId: 1, value: picked }])),
    ).toEqual(['answers.2']);
  });

  it('정규식 질문이 200개여도 서버를 오래 멈추지 않고, 정상 답은 모두 통과한다', () => {
    const submit = (regex: string, value: string) => {
      const ids = Array.from({ length: 200 }, (_, i) => i + 1);
      const form = content(
        ids.map((id) => question(id, { validation: { regex } })),
      );
      return checkAnswers(
        form,
        ids.map((questionId) => ({ questionId, value })),
      );
    };
    const start = performance.now();
    expect(failed(() => submit('^(a+)+$', `${'a'.repeat(40)}!`))).toHaveLength(
      200,
    );
    expect(performance.now() - start).toBeLessThan(2000);
    expect(submit('^\\d+$', '12')).toHaveLength(200);
  });

  it.each<[Partial<Question>, Answer['value'], Answer['value']]>([
    [{ validation: { regex: '^\\d+$' } }, '12', 'ab'],
    [{ validation: { regex: '^(a+)+$' } }, 'aaa', `${'a'.repeat(40)}!`],
    [{ type: 'NUMBER', validation: { integer: true, max: 3 } }, 3, 1.5],
    [{ type: 'SCALE' }, 5, 6],
    [{ type: 'DATE' }, '2026-02-28', '2026-02-30'],
    [{ type: 'TIME' }, '23:59', '24:00'],
    [{ type: 'DROPDOWN', options }, 'a', 'z'],
    [{ type: 'MULTI_CHOICE', options }, ['a', 'b'], ['a', 'a']],
    [{ type: 'RANKING', options }, ['b', 'a'], ['a']],
    [
      { type: 'GRID', options, rows: [{ id: 'r', label: 'R' }] },
      { r: 'a' },
      { r: 'z' },
    ],
    [{ type: 'FILE' }, ['f1'], ['f1', 'f2']],
    [{ type: 'FILE', validation: { maxFiles: 2 } }, ['f1', 'f2'], ['f1', 'f1']],
    [{ type: 'FILE' }, ['f1'], 'f1'],
  ])('%o', (patch, good, bad) => {
    const form = content([question(1, patch)]);
    expect(checkAnswers(form, [{ questionId: 1, value: good }])).toHaveLength(
      1,
    );
    expect(
      failed(() => checkAnswers(form, [{ questionId: 1, value: bad }])),
    ).toEqual(['answers.1']);
  });
});

describe('assertEditable', () => {
  const now = new Date('2026-12-24T00:00:00Z');
  const past = new Date(now.getTime() - 1);
  const future = new Date(now.getTime() + 1);

  it.each([
    [true, null],
    [true, future],
  ])('허용: allowEdit=%s, editUntil=%s', (allowEdit, editUntil) => {
    expect(() => assertEditable({ allowEdit, editUntil }, now)).not.toThrow();
  });

  it.each([
    [false, null],
    [false, future],
    [true, now],
    [true, past],
  ])('거절: allowEdit=%s, editUntil=%s', (allowEdit, editUntil) => {
    expect(() => assertEditable({ allowEdit, editUntil }, now)).toThrow();
  });
});

describe('pushHistory', () => {
  it('지금 답을 끝에 붙이고 최근 20개만 남긴다', () => {
    const submittedAt = new Date('2026-12-24T00:00:00Z');
    const updatedAt = new Date('2026-12-24T01:00:00Z');
    const base = { version: 1, answers: [], submittedAt };
    expect(pushHistory({ ...base, updatedAt: null, history: null })).toEqual([
      { version: 1, answers: [], submittedAt: submittedAt.toISOString() },
    ]);
    const history = Array.from({ length: 20 }, (_, i) => ({
      version: 1,
      answers: [{ questionId: 1, value: i }],
      submittedAt: submittedAt.toISOString(),
    }));
    const next = pushHistory({ ...base, version: 2, updatedAt, history });
    expect(next).toHaveLength(20);
    expect(next[0]).toEqual(history[1]);
    expect(next[19]).toEqual({
      version: 2,
      answers: [],
      submittedAt: updatedAt.toISOString(),
    });
  });
});
