import { Injectable } from '@nestjs/common';
import { FormEditor } from '../forms/form-editor.service.js';
import type { User } from '../users/user.entity.js';
import { LogicRule } from './logic-rule.entity.js';
import { recheckLogic } from './logic.rules.js';
import type { SaveLogic } from './logic.schema.js';

@Injectable()
export class LogicService {
  constructor(private readonly editor: FormEditor) {}

  /** 폼의 분기 규칙을 통째로 바꾼다. 역할·If-Match·DRAFT·revision은 질문 편집과 같은 규칙이다 */
  save(
    user: User,
    formId: number,
    ifMatch: number | null,
    { rules }: SaveLogic,
  ) {
    return this.editor.edit(user, formId, ifMatch, async (tx) => {
      await recheckLogic(tx, formId, rules);
      await tx.delete(LogicRule, { formId });
      await tx.insert(
        LogicRule,
        rules.map((r, position) => ({ ...r, formId, position })),
      );
    });
  }
}
