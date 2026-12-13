import { Injectable } from '@nestjs/common';
import { QuestionsService } from '../questions/questions.service.js';
import type { User } from '../users/user.entity.js';
import { LogicRule } from './logic-rule.entity.js';
import { recheckLogic } from './logic.rules.js';
import type { SaveLogic } from './logic.schema.js';

@Injectable()
export class LogicService {
  constructor(private readonly questions: QuestionsService) {}

  /** 폼의 분기 규칙을 통째로 바꾼다. 역할·If-Match·DRAFT·revision은 질문 편집과 같은 규칙이다 */
  save(
    user: User,
    formId: number,
    ifMatch: number | null,
    { rules }: SaveLogic,
  ) {
    return this.questions.edit(user, formId, ifMatch, async (tx) => {
      await recheckLogic(tx, formId, rules);
      await tx.delete(LogicRule, { formId });
      await tx.insert(
        LogicRule,
        rules.map((r, position) => ({ ...r, formId, position })),
      );
    });
  }
}
