import { ConflictException, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { assertSeats, lockCapacities } from '../capacity/seats.js';
import { FormAccess } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { Form } from '../forms/form.entity.js';
import { voteQuestion } from '../publishing/publishing.rules.js';
import { isTargeted } from '../publishing/targeted.js';
import { FormDraft } from '../responses/form-draft.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { checkAnswers } from '../responses/responses.rules.js';
import { User } from '../users/user.entity.js';
import type { Vote } from './votes.schema.js';
import { openResults } from '../publishing/public-results.js';
import { openForm } from '../publishing/open-form.js';
import { isDuplicateEntry } from '../config/db.js';

const limitExceeded = () =>
  new ConflictException({
    code: 'VOTE_LIMIT_EXCEEDED',
    message: '이미 투표했습니다',
  });

const notVoteForm = () =>
  new ConflictException({
    code: 'NOT_VOTE_FORM',
    message: '투표 폼이 아닙니다',
  });

@Injectable()
export class VotesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  /**
   * 투표는 응답자를 남기지 않는 응답이다. 누가 냈는지(FormSubmission)와 무엇을 골랐는지를
   * 잇는 값을 저장하지 않고, 그래서 수정·취소도 할 수 없다
   */
  async vote(user: User, formId: number, { optionIds }: Vote) {
    await this.dataSource
      .transaction(async (tx) => {
        // 잠금 순서는 응답 제출(ResponsesService)과 같아야 한다
        const form = await tx.findOne(Form, {
          where: { id: formId },
          lock: { mode: 'pessimistic_read' },
        });
        await tx.findOne(User, {
          select: { id: true },
          where: { id: user.id },
          lock: { mode: 'pessimistic_write' },
        });
        await lockCapacities(tx, formId);
        const { content, version } = await openForm(tx, user, form);
        if (!form!.voteMode) throw notVoteForm();
        const mine = { formId, userId: user.id };
        if (await tx.existsBy(FormSubmission, mine)) throw limitExceeded();
        const question = voteQuestion(content);
        const single = question.type !== 'MULTI_CHOICE';
        const answers = checkAnswers(content, [
          {
            questionId: question.id,
            value: single && optionIds.length === 1 ? optionIds[0] : optionIds,
          },
        ]);
        await assertSeats(tx, formId, answers);
        await tx.insert(FormSubmission, mine);
        await tx.insert(FormResponse, {
          id: randomBytes(32).toString('hex'),
          formId,
          version,
          respondentId: null,
          answers,
          requestHash: randomBytes(32).toString('hex'),
          submittedAt: new Date(),
        });
        await tx.delete(FormDraft, mine);
      })
      .catch((error: unknown) => {
        throw isDuplicateEntry(error) ? limitExceeded() : error;
      });
  }

  /** 마감 뒤에 폼 멤버, 투표한 사람, 응답 대상에게만. 폼이 없어도 같은 403이다 */
  result(user: User, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      const { form, versions } = await openResults(
        tx,
        await tx.findOneBy(Form, { id: formId }),
        () => this.canSee(tx, user, formId),
      );
      if (!form.voteMode) throw notVoteForm();
      const { id } = voteQuestion(versions[0].content);
      // 다시 게시하며 지운 선택지의 표도 센다
      const optionIds = new Set(
        versions.flatMap((v) =>
          v.content.questions
            .filter((q) => q.id === id)
            .flatMap((q) => q.options.map((o) => o.id)),
        ),
      );
      const picked = (
        await tx.find(FormResponse, {
          select: { answers: true },
          where: { formId },
        })
      )
        .flatMap((r) =>
          r.answers.filter((a) => a.questionId === id).map((a) => a.value),
        )
        .flat();
      return [...optionIds].map((optionId) => ({
        optionId,
        count: picked.filter((v) => v === optionId).length,
      }));
    });
  }

  private async canSee(tx: EntityManager, user: User, formId: number) {
    const mine = { formId, userId: user.id };
    if (await tx.existsBy(FormMember, mine)) {
      // 졸업·탈퇴한 공동작업자는 막는다
      await this.access.requireIn(tx, formId, user);
      return true;
    }
    return (
      (await tx.existsBy(FormSubmission, mine)) || isTargeted(tx, user, formId)
    );
  }
}
