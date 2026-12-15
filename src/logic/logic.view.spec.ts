import type { Form } from '../forms/form.entity.js';
import { toDetail } from '../forms/form.view.js';
import type { LogicRule } from './logic-rule.entity.js';

describe('폼 상세의 logic', () => {
  it('저장된 규칙을 내부 컬럼 없이 내려준다', () => {
    const rule = {
      formId: 7,
      id: 'r1',
      sourceQuestionId: 1,
      operator: 'EQUALS',
      value: 'a',
      action: 'SHOW',
      targetId: 2,
      combine: 'OR',
      position: 0,
    } as LogicRule;
    const { logic } = toDetail({ id: 7 } as Form, 'OWNER', [], [], [rule]);
    expect(logic).toEqual([
      {
        id: 'r1',
        sourceQuestionId: 1,
        operator: 'EQUALS',
        value: 'a',
        action: 'SHOW',
        targetId: 2,
        combine: 'OR',
      },
    ]);
  });
});
