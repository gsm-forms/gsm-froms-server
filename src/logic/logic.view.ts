import type { LogicRule } from './logic-rule.entity.js';

// formId·position은 내부 컬럼이라 내려주지 않는다
export const toRule = (r: LogicRule) => ({
  id: r.id,
  sourceQuestionId: r.sourceQuestionId,
  operator: r.operator,
  value: r.value,
  action: r.action,
  targetId: r.targetId,
  combine: r.combine,
});
