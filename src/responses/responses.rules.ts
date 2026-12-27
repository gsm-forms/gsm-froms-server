import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { runInNewContext } from 'node:vm';
import { z } from 'zod';
import { DEFAULT_MAX_FILES } from '../files/files.rules.js';
import type { VersionContent } from '../publishing/form-version.entity.js';
import type { Form } from '../forms/form.entity.js';
import type {
  Answer,
  FormResponse,
  PastAnswers,
} from './form-response.entity.js';

type Question = VersionContent['questions'][number];
type Rule = VersionContent['logic'][number];

export const alreadySubmitted = () =>
  new ConflictException({
    code: 'ALREADY_SUBMITTED',
    message: '이미 제출한 폼입니다',
  });

export const editNotAllowed = (message: string) =>
  new ForbiddenException({ code: 'EDIT_NOT_ALLOWED', message });

/** 지금 제출을 고칠 수 없으면 그 사유, 고칠 수 있으면 null */
export function editBlockReason(
  { allowEdit, editUntil }: Pick<Form, 'allowEdit' | 'editUntil'>,
  now: Date,
) {
  if (!allowEdit) return '수정을 허용하지 않는 폼입니다';
  return editUntil && editUntil <= now ? '수정 기한이 지났습니다' : null;
}

export function assertEditable(
  form: Pick<Form, 'allowEdit' | 'editUntil'>,
  now: Date,
) {
  const reason = editBlockReason(form, now);
  if (reason) throw editNotAllowed(reason);
}

/** 지금 답을 이력 끝에 붙인다 */
export const pushHistory = (
  r: Pick<
    FormResponse,
    'version' | 'answers' | 'submittedAt' | 'updatedAt' | 'history'
  >,
): PastAnswers[] =>
  // shortcut: 최근 20번만 남긴다. 전체 이력이 필요해지면 별도 테이블로 옮긴다
  [
    ...(r.history ?? []),
    {
      version: r.version,
      answers: r.answers,
      submittedAt: (r.updatedAt ?? r.submittedAt).toISOString(),
    },
  ].slice(-20);

const isEmpty = (v: unknown) =>
  v === undefined ||
  (typeof v === 'string' && !v.trim()) ||
  (typeof v === 'object' && v !== null && !Object.keys(v).length);

/** 값 하나와 규칙 하나의 비교. 답이 없으면 NOT_EQUALS만 참이다. 프론트(src/lib/answers.ts)와 같아야 한다 */
function matches({ operator, value }: Rule, answer: unknown): boolean {
  if (isEmpty(answer)) return operator === 'NOT_EQUALS';
  // 선택지는 id, GRID는 고른 열 id들로 비교한다
  const given = (
    typeof answer === 'object' ? Object.values(answer as object) : [answer]
  ).map(String);
  const wanted = [value].flat().map(String);
  const equals =
    given.length === wanted.length && wanted.every((w) => given.includes(w));
  if (operator === 'EQUALS') return equals;
  if (operator === 'NOT_EQUALS') return !equals;
  if (operator === 'CONTAINS') {
    return typeof answer === 'string'
      ? wanted.some((w) => answer.includes(w))
      : wanted.some((w) => given.includes(w));
  }
  // 크기 비교: 숫자는 수로, DATE·TIME 문자열은 사전순이 곧 시간순
  const a = typeof answer === 'number' ? answer : String(answer);
  const b = typeof answer === 'number' ? Number(wanted[0]) : wanted[0];
  if (operator === 'GT') return a > b;
  if (operator === 'GTE') return a >= b;
  if (operator === 'LT') return a < b;
  return a <= b;
}

/**
 * 질문의 섹션 순서(sectionAt)와, GO_TO_SECTION·SUBMIT 규칙이 건너뛰게 하는 구간(양 끝 섹션은 빼고).
 * 응답 화면(visibleQuestions)과 통계 숨김(results.rules)이 같은 기준을 쓴다
 */
export function skipRanges({ sections, questions }: VersionContent) {
  const order = new Map(sections.map((s, i) => [s.id, i]));
  const at = new Map(questions.map((q) => [q.id, order.get(q.sectionId)!]));
  const sectionAt = (questionId: number) => at.get(questionId)!;
  return {
    sectionAt,
    rangeOf: (r: Rule) => ({
      from: sectionAt(r.sourceQuestionId),
      to: r.action === 'SUBMIT' ? Infinity : order.get(r.targetId!)!,
    }),
    isBetween: (questionId: number, range: { from: number; to: number }) =>
      range.from < sectionAt(questionId) && sectionAt(questionId) < range.to,
  };
}

/**
 * 답에 따라 응답자에게 보이는 질문들.
 * - SHOW: 대상 질문은 조건이 참일 때만 보인다
 * - GO_TO_SECTION: 조건이 참이면 조건 질문의 섹션과 대상 섹션 사이를 건너뛴다
 * - SUBMIT: 조건이 참이면 조건 질문의 섹션 뒤를 모두 건너뛴다
 * SHOW는 같은 대상의 규칙들을 저장한 순서대로 combine(AND/OR)으로 잇는다.
 * GO_TO_SECTION·SUBMIT은 combine 없이, 조건 질문이 같은 섹션인 규칙 중 먼저 맞는 하나를 따른다(프론트와 같은 기준)
 */
export function visibleQuestions(
  content: VersionContent,
  answers: ReadonlyMap<number, unknown>,
): Question[] {
  const { questions, logic } = content;
  const { sectionAt, rangeOf, isBetween } = skipRanges(content);
  const byId = new Map(questions.map((q) => [q.id, q]));
  const shows = new Map<number, Rule[]>();
  const jumps = new Map<number, Rule[]>();
  for (const r of logic) {
    const [map, key] =
      r.action === 'SHOW'
        ? [shows, r.targetId!]
        : [jumps, sectionAt(r.sourceQuestionId)];
    map.set(key, [...(map.get(key) ?? []), r]);
  }
  const memo = new Map<number, boolean>();
  const visible = (q: Question): boolean => {
    const known = memo.get(q.id);
    if (known !== undefined) return known;
    memo.set(q.id, false); // 서로 물리는 조건은 숨김으로 본다
    const skipped = [...jumps].some(([from, rules]) => {
      // 뒤 섹션의 규칙까지 평가하면 순환으로 보고 숨길 수 있어 앞 섹션만 본다
      if (from >= sectionAt(q.id)) return false;
      const jump = rules.find(
        (r) => visible(byId.get(r.sourceQuestionId)!) && test(r),
      );
      return !!jump && isBetween(q.id, rangeOf(jump));
    });
    const rules = shows.get(q.id);
    const result = !skipped && (!rules || holds(rules));
    memo.set(q.id, result);
    return result;
  };
  // 숨은 조건 질문의 답은 없는 것으로 본다
  const test = (r: Rule): boolean => {
    const source = byId.get(r.sourceQuestionId)!;
    return matches(r, visible(source) ? answers.get(source.id) : undefined);
  };
  const holds = (rules: Rule[]): boolean =>
    rules.reduce((acc, r, i) => {
      const ok = test(r);
      if (i === 0) return ok;
      return r.combine === 'OR' ? acc || ok : acc && ok;
    }, false);
  return questions.filter(visible);
}

type RegexCheck = { questionId: number; regex: string; value: string };

/**
 * 정규식에 맞지 않는 답만 돌려준다. 폼 작성자가 쓴 것이라 백트래킹이 폭주해도 서버가 멈추지 않게 시간을 제한한다.
 * 질문마다 vm을 부르면 한도가 질문 수만큼 늘어나 한 번에 검사하고, 시간 안에 못 끝낸 것은 불일치로 본다
 */
function regexMismatches(checks: RegexCheck[]): RegexCheck[] {
  if (!checks.length) return [];
  const matched: boolean[] = [];
  try {
    runInNewContext(
      `for (const { regex, value } of checks) {
        let ok = false;
        try { ok = new RegExp(regex, 'u').test(value); } catch {}
        matched.push(ok);
      }`,
      { checks, matched },
      { timeout: 200 },
    );
  } catch {
    // 시간 초과: 끝낸 결과만 matched에 남는다
  }
  return checks.filter((_, i) => !matched[i]);
}

const unique = (v: string[]) => new Set(v).size === v.length;

/** 유형·검증 규칙에 맞지 않으면 사유, 맞으면 null */
function invalid(q: Question, value: unknown): string | null {
  const v = (q.validation ?? {}) as Record<string, number | undefined> & {
    integer?: boolean;
  };
  const ids = new Set(q.options.map((o) => o.id));
  const picked = z.array(z.string()).safeParse(value).data;
  const isPick = !!picked && unique(picked) && picked.every((p) => ids.has(p));
  switch (q.type) {
    case 'SHORT_TEXT':
    case 'LONG_TEXT':
      if (typeof value !== 'string') return '글자를 입력해 주세요';
      if (value.length < (v.minLength ?? 0)) return '글자 수가 모자랍니다';
      return value.length > (v.maxLength ?? 5000)
        ? '글자 수가 넘었습니다'
        : null;
    case 'NUMBER':
    case 'SCALE': {
      if (typeof value !== 'number') return '숫자를 입력해 주세요';
      const scale = q.type === 'SCALE';
      if ((scale || v.integer) && !Number.isInteger(value)) {
        return '정수를 입력해 주세요';
      }
      const min = v.min ?? (scale ? 1 : -Infinity);
      const max = v.max ?? (scale ? 5 : Infinity);
      return value < min || value > max ? '범위를 벗어났습니다' : null;
    }
    case 'DATE':
      return z.iso.date().safeParse(value).success
        ? null
        : 'YYYY-MM-DD 형식이어야 합니다';
    case 'TIME':
      return z.iso.time({ precision: -1 }).safeParse(value).success
        ? null
        : 'HH:mm 형식이어야 합니다';
    case 'SINGLE_CHOICE':
    case 'DROPDOWN':
      return ids.has(value as string) ? null : '없는 선택지입니다';
    case 'MULTI_CHOICE':
      if (!isPick) return '없거나 겹치는 선택지입니다';
      return picked.length < (v.minSelect ?? 0) ||
        picked.length > (v.maxSelect ?? Infinity)
        ? '선택 개수가 범위를 벗어났습니다'
        : null;
    case 'RANKING':
      return isPick && picked.length === ids.size
        ? null
        : '모든 선택지의 순위를 한 번씩 정해 주세요';
    case 'GRID': {
      const rows = new Set(q.rows.map((r) => r.id));
      const cells = z.record(z.string(), z.string()).safeParse(value).data;
      if (
        !cells ||
        !Object.entries(cells).every(([r, c]) => rows.has(r) && ids.has(c))
      ) {
        return '없는 행이나 열입니다';
      }
      return q.required && Object.keys(cells).length < rows.size
        ? '모든 행에 답해 주세요'
        : null;
    }
    case 'FILE':
      // 답은 업로드한 fileId 배열. 본인이 올린 파일인지는 제출할 때 확인한다
      return picked &&
        unique(picked) &&
        picked.length <= (v.maxFiles ?? DEFAULT_MAX_FILES)
        ? null
        : '파일 개수가 범위를 벗어났습니다';
  }
}

/** 게시 버전에 대어 필수·분기·선택지를 확인하고, 저장할 답(보이는 질문의 답)만 돌려준다 */
export function checkAnswers(
  content: VersionContent,
  answers: Answer[],
): Answer[] {
  const given = new Map(answers.map((a) => [a.questionId, a.value]));
  const known = new Set(content.questions.map((q) => q.id));
  const errors: { field: string; message: string }[] = [];
  const fail = (questionId: number, message: string) =>
    errors.push({ field: `answers.${questionId}`, message });
  if (given.size !== answers.length) {
    for (const [i, { questionId }] of answers.entries()) {
      if (answers.findIndex((a) => a.questionId === questionId) !== i) {
        fail(questionId, '같은 질문에 두 번 답했습니다');
      }
    }
  }
  for (const id of given.keys()) {
    if (!known.has(id)) fail(id, '이 폼에 없는 질문입니다');
  }
  const saved: Answer[] = [];
  const checks: RegexCheck[] = [];
  for (const q of visibleQuestions(content, given)) {
    const value = given.get(q.id);
    if (isEmpty(value)) {
      if (q.required) fail(q.id, '필수 질문입니다');
      continue;
    }
    const reason = invalid(q, value);
    if (reason) {
      fail(q.id, reason);
      continue;
    }
    saved.push({ questionId: q.id, value: value! });
    const regex = q.validation?.regex;
    if (typeof regex === 'string' && typeof value === 'string') {
      checks.push({ questionId: q.id, regex, value });
    }
  }
  for (const { questionId } of regexMismatches(checks)) {
    fail(questionId, '형식이 올바르지 않습니다');
  }
  if (errors.length) {
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: '응답을 확인해 주세요',
      details: errors,
    });
  }
  return saved;
}
