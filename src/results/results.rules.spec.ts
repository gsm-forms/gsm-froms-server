import type { VersionContent } from '../publishing/form-version.entity.js';
import {
  matchesSearch,
  statistics,
  kstDayStart,
  changeHistory,
} from './results.rules.js';

const question = (id: number, type: string) => ({
  id,
  sectionId: 1,
  type,
  title: `q${id}`,
  required: false,
  options: [
    { id: 'a', label: '사과' },
    { id: 'b', label: '배' },
  ],
  rows: [],
});

const content = {
  sections: [{ id: 1 }],
  questions: [question(1, 'SINGLE_CHOICE'), question(2, 'SHORT_TEXT')],
  // 1번에서 a를 골라야 2번이 보인다
  logic: [
    {
      sourceQuestionId: 1,
      operator: 'EQUALS',
      value: 'a',
      action: 'SHOW',
      targetId: 2,
      combine: 'AND',
    },
  ],
} as unknown as VersionContent;

const respond = (pick: string, text?: string) => ({
  version: 1,
  answers: [
    { questionId: 1, value: pick },
    ...(text ? [{ questionId: 2, value: text }] : []),
  ],
});

describe('statistics', () => {
  const versions = [{ version: 1, content }];

  it('5명 미만은 분포를 숨긴다', () => {
    const { questions } = statistics(
      versions,
      Array(4).fill(respond('a')),
      true,
    );
    expect(questions[0]).toMatchObject({
      answeredCount: 4,
      distribution: null,
      hidden: true,
    });
  });

  it('스킵과 무응답을 나눠 세고 주관식 원문은 내지 않는다', () => {
    const { totalResponses, questions } = statistics(
      versions,
      [...Array(5).fill(respond('a', '원문')), respond('a'), respond('b')],
      true,
    );
    expect(totalResponses).toBe(7);
    expect(questions[0].distribution).toEqual([
      // b=1을 숨기면 7-6으로 드러나므로 a도 숨긴다
      { value: 'a', label: '사과', count: null },
      { value: 'b', label: '배', count: null },
    ]);
    expect(questions[1]).toMatchObject({
      answeredCount: 5,
      skippedCount: 1,
      unansweredCount: 1,
      distribution: null,
    });
  });
});

describe('선택지별 소그룹 숨김', () => {
  const distributionOf = (type: string, values: unknown[]) =>
    statistics(
      [
        {
          version: 1,
          content: {
            sections: [{ id: 1 }],
            questions: [
              {
                ...question(1, type),
                options: ['a', 'b', 'c'].map((id) => ({ id, label: id })),
              },
            ],
            logic: [],
          } as unknown as VersionContent,
        },
      ],
      values.map((value) => ({
        version: 1,
        answers: [{ questionId: 1, value: value as string }],
      })),
    ).questions[0].distribution;
  const of = (n: number, value: unknown) => Array<unknown>(n).fill(value);

  it('하나만 고르는 문항은 뺄셈으로 알 수 없게 더 숨긴다', () => {
    const values = [...of(9, 'a'), ...of(6, 'b'), ...of(1, 'c')];
    expect(distributionOf('SINGLE_CHOICE', values)).toMatchObject([
      { count: 9 },
      { count: null },
      { count: null },
    ]);
  });

  it('여러 개 고르는 문항은 5명 미만 선택지만 숨긴다', () => {
    const values = [...of(6, ['a', 'b']), ['c']];
    expect(distributionOf('MULTI_CHOICE', values)).toMatchObject([
      { count: 6 },
      { count: 6 },
      { count: null },
    ]);
  });

  it('숫자 답은 5명 미만인 값을 내지 않는다', () => {
    const values = [...of(9, 1), ...of(3, 2), ...of(2, 3)];
    expect(distributionOf('NUMBER', values)).toEqual([{ value: 1, count: 9 }]);
  });
});

describe('숨긴 값이 역산되지 않게', () => {
  const answers = [...Array(6).fill(respond('a')), respond('b')];

  it('원문 권한이 없으면 분기 관련 문항의 수를 모두 숨긴다', () => {
    const { questions } = statistics([{ version: 1, content }], answers);
    for (const q of questions) {
      expect(q).toMatchObject({
        answeredCount: null,
        skippedCount: null,
        unansweredCount: null,
        distribution: null,
        hidden: true,
      });
    }
  });

  it('섹션 이동으로 건너뛰는 문항도 숨기고, 무관한 문항은 보인다', () => {
    const jump = {
      sections: [{ id: 1 }, { id: 2 }, { id: 3 }],
      questions: [
        question(1, 'SINGLE_CHOICE'),
        { ...question(2, 'SHORT_TEXT'), sectionId: 2 },
        { ...question(3, 'SHORT_TEXT'), sectionId: 3 },
      ],
      logic: [{ ...content.logic[0], action: 'GO_TO_SECTION', targetId: 3 }],
    } as unknown as VersionContent;
    const { questions } = statistics([{ version: 1, content: jump }], answers);
    expect(questions.map((q) => q.answeredCount)).toEqual([null, null, 0]);
  });

  it('지운 선택지의 답도 세고 숨김 판단에 넣는다', () => {
    const of = (ids: string[]) =>
      ({
        sections: [{ id: 1 }],
        questions: [
          {
            ...question(1, 'SINGLE_CHOICE'),
            options: ids.map((id) => ({ id, label: id })),
          },
        ],
        logic: [],
      }) as unknown as VersionContent;
    const { questions } = statistics(
      [
        { version: 1, content: of(['a', 'b']) },
        { version: 2, content: of(['a', 'c']) },
      ],
      [...Array(5).fill(respond('a')), respond('b')],
    );
    expect(questions[0].distribution).toEqual([
      { value: 'a', label: 'a', count: null },
      { value: 'c', label: 'c', count: 0 },
      { value: 'b', label: 'b', count: null },
    ]);
  });
});

describe('matchesSearch', () => {
  const { answers } = respond('a', 'Hello');

  it('라벨·글자·이름으로 찾고 questionId로 좁힌다', () => {
    expect(matchesSearch(content, answers, { keyword: '사과' })).toBe(true);
    expect(matchesSearch(content, answers, { keyword: 'hello' })).toBe(true);
    expect(matchesSearch(content, answers, { keyword: '홍' }, ['홍길동'])).toBe(
      true,
    );
    expect(
      matchesSearch(content, answers, { keyword: 'hello', questionId: 1 }),
    ).toBe(false);
    expect(matchesSearch(content, answers, { questionId: 3 })).toBe(false);
  });
});

it('kstDayStart는 KST 0시에 날짜가 바뀐다', () => {
  const start = (iso: string) => kstDayStart(new Date(iso)).toISOString();
  expect(start('2026-12-24T14:59:59.999Z')).toBe('2026-12-23T15:00:00.000Z');
  expect(start('2026-12-24T15:00:00.000Z')).toBe('2026-12-24T15:00:00.000Z');
});

it('changeHistory는 수정마다 바뀐 문항만 낸다', () => {
  const at = (n: number) => `2026-12-0${n}T00:00:00.000Z`;
  expect(
    changeHistory({
      version: 2,
      answers: [{ questionId: 1, value: 'b' }],
      submittedAt: new Date(at(1)),
      updatedAt: new Date(at(2)),
      history: [
        {
          version: 1,
          answers: [
            { questionId: 1, value: 'a' },
            { questionId: 2, value: 'x' },
          ],
          submittedAt: at(1),
        },
      ],
    }),
  ).toEqual([{ changedAt: at(2), version: 2, changedQuestionIds: [1, 2] }]);
});
