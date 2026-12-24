import { z } from 'zod';
import {
  ANONYMITIES,
  RESULT_VISIBILITIES,
  VISIBILITIES,
} from '../forms/form.entity.js';
import { AUDIENCE_TYPES } from './form-audience.entity.js';
import { STATUS_ACTIONS } from './publishing.rules.js';

const date = z.iso.datetime({ offset: true }).transform((v) => new Date(v));

export const changeStatusSchema = z
  .strictObject({
    action: z.enum(STATUS_ACTIONS),
    publishAt: date.optional(),
  })
  .refine(
    (v) => v.publishAt === undefined || v.action === 'SCHEDULE',
    'publishAt은 SCHEDULE에서만 씁니다',
  );
export type ChangeStatus = z.infer<typeof changeStatusSchema>;

export const settingsSchema = z
  .strictObject({
    visibility: z.enum(VISIBILITIES),
    openAt: date.nullable(),
    closeAt: date.nullable(),
    allowEdit: z.boolean(),
    editUntil: date.nullable(),
    anonymity: z.enum(ANONYMITIES),
    voteMode: z.boolean(),
    resultVisibility: z.enum(RESULT_VISIBILITIES),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, '수정할 값이 없습니다');
export type Settings = z.infer<typeof settingsSchema>;

const grade = z.coerce.number().int().min(1).max(3);
const classNum = z.coerce.number().int().min(1).max(20);
const studentId = z.coerce.number().int().min(1).max(4294967295);

export const audienceSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ALL') }),
  z.strictObject({
    type: z.literal('GRADE'),
    grades: z.array(grade).min(1).max(3),
  }),
  z.strictObject({
    type: z.literal('CLASS'),
    classes: z.array(z.strictObject({ grade, classNum })).min(1).max(60),
  }),
  z.strictObject({
    type: z.literal('CUSTOM'),
    studentIds: z.array(studentId).min(1).max(1000),
  }),
]);
export type Audience = z.infer<typeof audienceSchema>;

// 쿼리의 목록은 `grades=1,2`와 `grades=1&grades=2` 둘 다 받는다
const list = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => [v].flat().flatMap((s) => s.split(',')))
  .optional();

/** 미리보기 쿼리. classes는 `학년-반`(예: 1-2). 바꿔서 본문과 같은 규칙으로 검증한다 */
export const audiencePreviewSchema = z
  .strictObject({
    type: z.enum(AUDIENCE_TYPES),
    grades: list,
    classes: list,
    studentIds: list,
  })
  .transform(
    ({ classes, ...query }) =>
      Object.fromEntries(
        Object.entries({
          ...query,
          classes: classes?.map((c) => {
            const [g, n, ...rest] = c.split('-');
            return { grade: g, classNum: rest.length ? '' : n };
          }),
        }).filter(([, v]) => v !== undefined),
      ) as z.input<typeof audienceSchema>,
  )
  .pipe(audienceSchema);

export const versionSchema = z.coerce.number().int().min(1).max(4294967295);
