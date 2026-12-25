import { z } from 'zod';
import { LOGIC_ACTIONS, LOGIC_OPERATORS } from './logic-rule.entity.js';
import { uint } from '../http/id.js';

const id = uint;
const text = z.string().max(500);

const rule = z
  .strictObject({
    id: z.string().min(1).max(36),
    sourceQuestionId: id,
    operator: z.enum(LOGIC_OPERATORS),
    value: z.union([text, z.number(), z.array(text).max(100)]),
    action: z.enum(LOGIC_ACTIONS),
    targetId: id.nullable().default(null),
    combine: z.enum(['AND', 'OR']).default('AND'),
  })
  .refine((r) => (r.action === 'SUBMIT') === (r.targetId === null), {
    path: ['targetId'],
    message: 'SUBMIT은 targetId가 없어야 하고, 다른 동작은 있어야 합니다',
  });

export const saveLogicSchema = z.strictObject({
  rules: z.array(rule).max(500),
});
export type SaveLogic = z.infer<typeof saveLogicSchema>;
