import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Choice, QuestionType } from './question.entity.js';
import type { ReorderQuestions, UpdateQuestion } from './questions.schema.js';

const text = z.strictObject({
  minLength: z.number().int().min(0).max(5000).optional(),
  maxLength: z.number().int().min(1).max(5000).optional(),
  regex: z.string().max(200).optional(),
});
const number = z.strictObject({
  min: z.number().optional(),
  max: z.number().optional(),
  integer: z.boolean().optional(),
});
const scale = z.strictObject({
  min: z.union([z.literal(0), z.literal(1)]),
  max: z.number().int().min(2).max(10),
  minLabel: z.string().max(50).optional(),
  maxLabel: z.string().max(50).optional(),
});
const multi = z.strictObject({
  minSelect: z.number().int().min(0).max(100).optional(),
  maxSelect: z.number().int().min(1).max(100).optional(),
});
const file = z.strictObject({
  maxFiles: z.number().int().min(1).max(10).optional(),
  maxSizeMb: z.number().int().min(1).max(20).optional(),
  extensions: z.array(z.string().max(10)).max(20).optional(),
});

// 여기에 없는 유형은 validation을 받지 않는다
const VALIDATION: Partial<Record<QuestionType, z.ZodType>> = {
  SHORT_TEXT: text,
  LONG_TEXT: text,
  NUMBER: number,
  SCALE: scale,
  MULTI_CHOICE: multi,
  FILE: file,
};
const CHOICE_TYPES: QuestionType[] = [
  'SINGLE_CHOICE',
  'MULTI_CHOICE',
  'DROPDOWN',
  'RANKING',
  'GRID',
];
export const usesOptions = (type: QuestionType) => CHOICE_TYPES.includes(type);

const bad = (code: string, message: string) =>
  new BadRequestException({ code, message });

/** 선택지에 id를 붙인다. 이미 있던 id만 유지하고 나머지는 새로 만든다 */
export function withIds(
  input: { id?: string; label: string }[] | null | undefined,
  old: Choice[] | null = null,
): Choice[] | null {
  if (!input?.length) return null;
  const known = new Set(old?.map((c) => c.id));
  const used = new Set<string>();
  return input.map(({ id, label }) => {
    const keep = id && known.has(id) && !used.has(id) ? id : randomUUID();
    used.add(keep);
    return { id: keep, label };
  });
}

/** 유형을 바꿀 때 새 유형이 쓰지 않는 options·rows·validation을 비운다 (보낸 값은 호출한 쪽이 덮어쓴다) */
export function resetForType(q: {
  type: QuestionType;
  options: Choice[] | null;
  rows: Choice[] | null;
  validation: Record<string, unknown> | null;
}): void {
  if (!usesOptions(q.type)) q.options = null;
  if (q.type !== 'GRID') q.rows = null;
  q.validation = null;
}

/** 유형에 맞게 options·rows·validation을 검증한다. 틀리면 400 */
export function checkQuestion(q: {
  type: QuestionType;
  options: Choice[] | null;
  rows: Choice[] | null;
  validation: Record<string, unknown> | null;
}): void {
  const isChoice = usesOptions(q.type);
  const isGrid = q.type === 'GRID';
  if (isChoice && (q.options?.length ?? 0) < 2) {
    throw bad('OPTIONS_REQUIRED', '선택형 질문은 선택지가 2개 이상 필요합니다');
  }
  if (isGrid && !q.rows?.length) {
    throw bad('OPTIONS_REQUIRED', 'GRID는 행이 1개 이상 필요합니다');
  }
  if (!isChoice && q.options) {
    throw bad('VALIDATION_FAILED', `${q.type}은 options를 쓰지 않습니다`);
  }
  if (!isGrid && q.rows) {
    throw bad('VALIDATION_FAILED', 'rows는 GRID에서만 쓸 수 있습니다');
  }
  if (!q.validation) return;
  const schema = VALIDATION[q.type];
  const parsed = schema?.safeParse(q.validation);
  if (!parsed?.success) {
    throw bad('VALIDATION_FAILED', `${q.type}에 맞지 않는 validation입니다`);
  }
  const v = q.validation as Record<string, string | number | undefined>;
  if (v.regex !== undefined) {
    try {
      new RegExp(String(v.regex), 'u');
    } catch {
      throw bad('INVALID_REGEX', '정규식이 올바르지 않습니다');
    }
  }
  const count = q.options?.length ?? 0;
  for (const key of ['minSelect', 'maxSelect']) {
    if (typeof v[key] === 'number' && v[key] > count) {
      throw bad('VALIDATION_FAILED', `${key}가 선택지 수보다 큽니다`);
    }
  }
  const lo = v.minLength ?? v.min ?? v.minSelect;
  const hi = v.maxLength ?? v.max ?? v.maxSelect;
  if (typeof lo === 'number' && typeof hi === 'number' && lo > hi) {
    throw bad('VALIDATION_FAILED', '최솟값이 최댓값보다 큽니다');
  }
}

// 아래는 폼 편집(QuestionsService)과 템플릿 편집(TemplateEditorService)이 함께 쓴다
export const MAX_SECTIONS = 50;
export const MAX_QUESTIONS = 200;

export const sectionNotFound = () =>
  new NotFoundException('섹션을 찾을 수 없습니다');
export const questionNotFound = () =>
  new NotFoundException('질문을 찾을 수 없습니다');
export const limitExceeded = (what: string, max: number, owner = '폼') =>
  bad('LIMIT_EXCEEDED', `${what}은 ${owner}당 ${max}개까지 만들 수 있습니다`);

/** 지운 뒤 생긴 빈 번호를 메운다 */
export const compact = <T extends { position: number }>(list: T[]): T[] =>
  list.map((s, i) => ((s.position = i), s));

/** `item`을 `index`번째에 끼워 넣고 0부터 다시 번호를 매긴다 (기본은 맨 뒤) */
export function place<T extends { position: number }>(
  siblings: T[],
  item: T,
  index = siblings.length,
): T[] {
  const list = siblings.filter((s) => s !== item);
  list.splice(Math.min(index, list.length), 0, item);
  return compact(list);
}

/** 보낸 값만 질문에 덮어쓰고 검증한다 */
export function applyQuestionPatch(
  q: Parameters<typeof checkQuestion>[0] & {
    title: string;
    required: boolean;
    description: string | null;
  },
  dto: UpdateQuestion,
): void {
  if (dto.type !== undefined && dto.type !== q.type) {
    q.type = dto.type;
    resetForType(q);
  }
  q.title = dto.title ?? q.title;
  q.required = dto.required ?? q.required;
  if (dto.description !== undefined) q.description = dto.description;
  if (dto.options !== undefined) q.options = withIds(dto.options, q.options);
  if (dto.rows !== undefined) q.rows = withIds(dto.rows, q.rows);
  if (dto.validation !== undefined) q.validation = dto.validation;
  checkQuestion(q);
}

/** 복제할 때 선택지·행에 새 id를 붙인다 */
export const copyChoices = (choices: Choice[] | null) =>
  withIds(choices?.map(({ label }) => ({ label })));

/** 질문의 섹션·순서를 `items`대로 바꾼다. 목록이 지금 질문과 다르면 화면이 오래된 것이라 409 */
export function applyOrder(
  questions: { id: number; sectionId: number; position: number }[],
  sectionIds: Set<number>,
  items: ReorderQuestions['items'],
  owner = '폼',
): void {
  const byId = new Map(questions.map((q) => [q.id, q]));
  if (
    items.length !== questions.length ||
    new Set(items.map((i) => i.questionId)).size !== items.length ||
    !items.every((i) => byId.has(i.questionId))
  ) {
    throw new ConflictException({
      code: 'REVISION_CONFLICT',
      message: '질문 목록이 바뀌었습니다. 새로 불러온 뒤 다시 시도하세요',
    });
  }
  if (!items.every((i) => sectionIds.has(i.sectionId))) {
    throw new NotFoundException(`이 ${owner}에 없는 섹션입니다`);
  }
  const next = new Map<number, number>();
  // 같은 order는 보낸 순서를 유지한다 (toSorted는 안정 정렬)
  for (const item of items.toSorted((a, b) => a.order - b.order)) {
    const q = byId.get(item.questionId)!;
    q.sectionId = item.sectionId;
    q.position = next.get(item.sectionId) ?? 0;
    next.set(item.sectionId, q.position + 1);
  }
}
