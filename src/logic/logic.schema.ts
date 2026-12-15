import { z } from 'zod';
import { LOGIC_ACTIONS, LOGIC_OPERATORS } from './logic-rule.entity.js';

const id = z.number().int().min(1).max(4294967295);
const text = z.string().max(500);

const rule = z.strictObject({
  id: z.string().min(1).max(36),
  sourceQuestionId: id,
  operator: z.enum(LOGIC_OPERATORS),
  value: z.union([text, z.number(), z.array(text).max(100)]),
  action: z.enum(LOGIC_ACTIONS),
  targetId: id,
  combine: z.enum(['AND', 'OR']).default('AND'),
});

export const saveLogicSchema = z.strictObject({
  rules: z.array(rule).max(500),
});
export type SaveLogic = z.infer<typeof saveLogicSchema>;
