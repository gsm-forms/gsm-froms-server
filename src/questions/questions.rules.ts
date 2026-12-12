import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Choice, QuestionType } from './question.entity.js';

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
