import { isDeepStrictEqual } from 'node:util';
import { KST } from '../config/kst.js';
import type {
  FormVersion,
  VersionContent,
} from '../publishing/form-version.entity.js';
import type { CanceledResponse } from '../responses/canceled-response.entity.js';
import type {
  Answer,
  FormResponse,
} from '../responses/form-response.entity.js';
import { skipRanges, visibleQuestions } from '../responses/responses.rules.js';

export const MIN_GROUP = 5;

type Question = VersionContent['questions'][number];
type Response = { version: number; answers: Answer[] };

/** 답에서 검색할 글자들. 선택지 id는 라벨로 바꾼다 */
function answerTexts(q: Question, value: Answer['value']): string[] {
  const label = new Map(q.options.map((o) => [o.id, o.label]));
  const values = typeof value === 'object' ? Object.values(value) : [value];
  return values.map((v) => label.get(String(v)) ?? String(v));
}

/** keyword·questionId에 맞는 응답인지. names는 실명 폼에서만 넘긴다 */
export function matchesSearch(
  content: VersionContent,
  answers: Answer[],
  { keyword, questionId }: { keyword?: string; questionId?: number },
  names: string[] = [],
): boolean {
  const scoped = questionId
    ? answers.filter((a) => a.questionId === questionId)
    : answers;
  if (!keyword) return !questionId || scoped.length > 0;
  const byId = new Map(content.questions.map((q) => [q.id, q]));
  const texts = scoped.flatMap((a) =>
    answerTexts(byId.get(a.questionId)!, a.value),
  );
  if (!questionId) texts.push(...names);
  const needle = keyword.toLowerCase();
  return texts.some((t) => t.toLowerCase().includes(needle));
}

/** 검색에 맞는 응답만. 이름·학번은 실명 폼에서만 찾는다 */
export const search = (
  versions: FormVersion[],
  responses: FormResponse[],
  filter: { keyword?: string; questionId?: number },
  named: boolean,
) => {
  const contents = new Map(versions.map((v) => [v.version, v.content]));
  return responses.filter((r) =>
    matchesSearch(
      contents.get(r.version)!,
      r.answers,
      filter,
      named && r.respondent
        ? [r.respondent.name ?? '', String(r.respondent.studentNumber)]
        : [],
    ),
  );
};

// DB에서 정렬하면 답(JSON)까지 sort_buffer에 올라 큰 응답에서 'Out of sort memory'가 난다
type Sortable = Pick<CanceledResponse, 'id' | 'submittedAt'>;
export const bySubmitted = (a: Sortable, b: Sortable) =>
  a.submittedAt!.getTime() - b.submittedAt!.getTime();
export const byId = (a: Sortable, b: Sortable) => a.id.localeCompare(b.id);

/**
 * 5명 미만인 칸을 고른다. exclusive(한 사람이 한 칸만 고름)면 전체에서 빼서 알아낼 수 없게
 * 숨긴 칸이 2개 이상, 합이 5명 이상이 될 때까지 작은 칸부터 더 숨긴다
 */
function smallGroups(counts: number[], exclusive: boolean): Set<number> {
  const hidden = new Set<number>();
  let total = 0;
  const ascending = counts
    .map((count, i) => ({ count, i }))
    .filter((c) => c.count > 0)
    .sort((a, b) => a.count - b.count);
  for (const { count, i } of ascending) {
    const enough =
      !exclusive || !hidden.size || (hidden.size > 1 && total >= MIN_GROUP);
    if (count >= MIN_GROUP && enough) break;
    hidden.add(i);
    total += count;
  }
  return hidden;
}

/** 숨길 칸은 선택지는 남기고 수치만 null로 */
function mask<T extends { count: number }>(cells: T[], exclusive: boolean) {
  const hidden = smallGroups(
    cells.map((c) => c.count),
    exclusive,
  );
  return cells.map((c, i) =>
    hidden.has(i)
      ? { ...c, count: null, ...('averageRank' in c && { averageRank: null }) }
      : c,
  );
}

/** 유형별 분포. 주관식 원문은 통계 권한(EDITOR·VIEWER)에 보이면 안 되므로 만들지 않는다 */
function distribution(q: Question, values: Answer['value'][]) {
  const count = (list: unknown[], v: unknown) =>
    list.filter((x) => x === v).length;
  switch (q.type) {
    case 'SHORT_TEXT':
    case 'LONG_TEXT':
    case 'FILE':
      return null;
    case 'SINGLE_CHOICE':
    case 'DROPDOWN':
    case 'MULTI_CHOICE': {
      const picked = values.flat();
      return mask(
        q.options.map((o) => ({
          value: o.id,
          label: o.label,
          count: count(picked, o.id),
        })),
        q.type !== 'MULTI_CHOICE',
      );
    }
    case 'RANKING':
      return mask(
        q.options.map((o) => {
          const ranks = (values as string[][])
            .map((v) => v.indexOf(o.id) + 1)
            .filter(Boolean);
          return {
            value: o.id,
            label: o.label,
            count: ranks.length,
            averageRank: ranks.length
              ? ranks.reduce((a, b) => a + b, 0) / ranks.length
              : null,
          };
        }),
        false,
      );
    case 'GRID':
      return q.rows.flatMap((row) => {
        const picked = (values as Record<string, string>[]).map(
          (v) => v[row.id],
        );
        const cells = q.options.map((o) => ({
          rowId: row.id,
          rowLabel: row.label,
          value: o.id,
          label: o.label,
          count: count(picked, o.id),
        }));
        return mask(cells, true);
      });
    default: {
      // NUMBER, SCALE, DATE, TIME: 나온 값별 개수. 값 자체가 개인의 답이라 숨길 값은 통째로 뺀다
      const cells = [...new Set(values)]
        .sort((a, b) => (a < b ? -1 : 1))
        .map((value) => ({ value, count: count(values, value) }));
      const hidden = smallGroups(
        cells.map((c) => c.count),
        true,
      );
      return cells.filter((_, i) => !hidden.has(i));
    }
  }
}

/** 분기 조건이 되거나, 분기에 따라 보이거나 건너뛰는 문항 */
function branchQuestions(content: VersionContent) {
  const { rangeOf, isBetween } = skipRanges(content);
  return content.logic.flatMap((r) => {
    if (r.action === 'SHOW') return [r.sourceQuestionId, r.targetId!];
    const range = rangeOf(r);
    const skippable = content.questions.filter((q) => isBetween(q.id, range));
    return [r.sourceQuestionId, ...skippable.map((q) => q.id)];
  });
}

/** 지운 선택지·행도 옛 답에는 남아 있어, 빼고 세면 전체에서 뺀 값으로 드러난다 */
const union = <T extends { id: string }>(newer: T[], older: T[]) => [
  ...newer,
  ...older.filter((o) => !newer.some((n) => n.id === o.id)),
];

/**
 * 문항별 집계. 게시 버전이 여럿이면 질문 id로 합치고, 정의는 그 질문이 있는 가장 새 버전을 쓴다.
 * 문항마다 answered + skipped(분기로 안 보임) + unanswered = 그 질문이 있는 버전의 응답 수.
 * 원문을 못 보는 역할(canReadRaw=false)에게는 분기 관련 문항의 수를 모두 숨긴다.
 * 받는 중인 투표(sealed)는 역할과 상관없이 모든 문항을 숨긴다
 */
export function statistics(
  versions: { version: number; content: VersionContent }[],
  responses: Response[],
  canReadRaw = false,
  sealed = false,
) {
  const latest = new Map<number, Question>();
  const contents = new Map<number, VersionContent>();
  // 최신 버전의 질문 순서가 먼저 오도록 새 버전부터 본다
  for (const v of [...versions].sort((a, b) => b.version - a.version)) {
    contents.set(v.version, v.content);
    for (const q of v.content.questions) {
      const newer = latest.get(q.id);
      if (!newer) latest.set(q.id, q);
      else if (newer.type === q.type) {
        latest.set(q.id, {
          ...newer,
          options: union(newer.options, q.options),
          rows: union(newer.rows, q.rows),
        });
      }
    }
  }
  const tally = new Map(
    [...latest.keys()].map((id) => [
      id,
      {
        skipped: 0,
        unanswered: 0,
        answered: 0,
        values: [] as Answer['value'][],
      },
    ]),
  );
  for (const response of responses) {
    const content = contents.get(response.version)!;
    const given = new Map(response.answers.map((a) => [a.questionId, a.value]));
    const visible = new Set(visibleQuestions(content, given).map((q) => q.id));
    for (const q of content.questions) {
      const t = tally.get(q.id)!;
      const value = given.get(q.id);
      if (!visible.has(q.id)) t.skipped++;
      else if (value === undefined) t.unanswered++;
      else {
        t.answered++;
        // 유형을 바꾼 질문의 옛 답은 모양이 달라 분포에 넣지 않는다
        if (q.type === latest.get(q.id)!.type) t.values.push(value);
      }
    }
  }
  const restricted = new Set(
    sealed
      ? latest.keys()
      : canReadRaw
        ? []
        : versions.flatMap((v) => branchQuestions(v.content)),
  );
  return {
    totalResponses: responses.length,
    questions: [...latest.values()].map((q) => {
      const { answered, skipped, unanswered, values } = tally.get(q.id)!;
      if (restricted.has(q.id)) {
        return {
          questionId: q.id,
          title: q.title,
          type: q.type,
          answeredCount: null,
          skippedCount: null,
          unansweredCount: null,
          distribution: null,
          hidden: true,
        };
      }
      const hidden = values.length < MIN_GROUP;
      return {
        questionId: q.id,
        title: q.title,
        type: q.type,
        answeredCount: answered,
        skippedCount: skipped,
        unansweredCount: unanswered,
        distribution: hidden ? null : distribution(q, values),
        ...(hidden && { hidden }),
      };
    }),
  };
}

const DAY = 24 * 3_600_000;

/** 한국 시간으로 now가 속한 날의 0시 */
export const kstDayStart = (now: Date) =>
  new Date(Math.floor((now.getTime() + KST) / DAY) * DAY - KST);

export const responseStatus = ({ updatedAt }: { updatedAt: Date | null }) =>
  updatedAt ? 'EDITED' : 'SUBMITTED';

/** 수정할 때마다 언제 어떤 문항이 바뀌었는지. 오래된 것부터, 남아 있는 이력(최근 20번) 안에서만 */
export function changeHistory(
  r: Pick<
    FormResponse,
    'version' | 'answers' | 'submittedAt' | 'updatedAt' | 'history'
  >,
) {
  const states = [
    ...(r.history ?? []),
    {
      version: r.version,
      answers: r.answers,
      submittedAt: (r.updatedAt ?? r.submittedAt).toISOString(),
    },
  ];
  const values = (answers: Answer[]) =>
    new Map(answers.map((a) => [a.questionId, a.value]));
  return states.slice(1).map((next, i) => {
    const before = values(states[i].answers);
    const after = values(next.answers);
    return {
      changedAt: next.submittedAt,
      version: next.version,
      changedQuestionIds: [
        ...new Set([...before.keys(), ...after.keys()]),
      ].filter((id) => !isDeepStrictEqual(before.get(id), after.get(id))),
    };
  });
}
