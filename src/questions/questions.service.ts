import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { FormAccess } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { LogicRule } from '../logic/logic-rule.entity.js';
import {
  assertNotReferenced,
  assertOptionsKept,
  recheckLogic,
} from '../logic/logic.rules.js';
import type { User } from '../users/user.entity.js';
import { FormSection } from './form-section.entity.js';
import { Question } from './question.entity.js';
import {
  applyOrder,
  applyQuestionPatch,
  checkQuestion,
  compact,
  copyChoices,
  limitExceeded,
  MAX_QUESTIONS,
  MAX_SECTIONS,
  place,
  questionNotFound,
  sectionNotFound,
  withIds,
} from './questions.rules.js';
import type {
  CreateQuestion,
  CreateSection,
  ReorderQuestions,
  UpdateQuestion,
  UpdateSection,
} from './questions.schema.js';
import { toQuestion, toSection } from './questions.view.js';
import {
  assertRevision,
  lockForm,
  requireIfMatch,
} from '../forms/form-edit.js';

@Injectable()
export class QuestionsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  createSection(user: User, formId: number, dto: CreateSection) {
    return this.edit(user, formId, undefined, async (tx) => {
      const siblings = await this.sections(tx, formId);
      if (siblings.length >= MAX_SECTIONS) {
        throw limitExceeded('섹션', MAX_SECTIONS);
      }
      const section = tx.create(FormSection, {
        formId,
        title: dto.title,
        description: dto.description ?? null,
      });
      await tx.save(FormSection, place(siblings, section, dto.order));
      return { id: section.id };
    });
  }

  updateSection(
    user: User,
    formId: number,
    sectionId: number,
    ifMatch: number | null,
    dto: UpdateSection,
  ) {
    return this.edit(user, formId, ifMatch, async (tx) => {
      const section = await tx.findOneBy(FormSection, {
        id: sectionId,
        formId,
      });
      if (!section) throw sectionNotFound();
      if (dto.title !== undefined) section.title = dto.title;
      if (dto.description !== undefined) {
        section.description = dto.description;
      }
      const list =
        dto.order === undefined
          ? [section]
          : place(
              // 같은 행이 다른 객체로 한 번 더 들어가지 않게 id로 뺀다
              (await this.sections(tx, formId)).filter(
                (s) => s.id !== sectionId,
              ),
              section,
              dto.order,
            );
      await tx.save(FormSection, list);
      if (dto.order !== undefined) await recheckLogic(tx, formId);
      return toSection(section);
    });
  }

  deleteSection(
    user: User,
    formId: number,
    sectionId: number,
    ifMatch: number | null,
  ) {
    return this.edit(user, formId, ifMatch, async (tx) => {
      const ids = (
        await tx.find(Question, { select: { id: true }, where: { sectionId } })
      ).map((q) => q.id);
      await assertNotReferenced(tx, formId, ids, sectionId);
      // 섹션을 지우면 그 안의 질문도 FK cascade로 함께 지워진다
      const { affected } = await tx.delete(FormSection, {
        id: sectionId,
        formId,
      });
      if (!affected) throw sectionNotFound();
      await tx.save(FormSection, compact(await this.sections(tx, formId)));
    });
  }

  createQuestion(user: User, formId: number, dto: CreateQuestion) {
    return this.edit(user, formId, undefined, async (tx) => {
      if (!(await tx.existsBy(FormSection, { id: dto.sectionId, formId }))) {
        throw sectionNotFound();
      }
      const question = tx.create(Question, {
        formId,
        sectionId: dto.sectionId,
        type: dto.type,
        title: dto.title,
        description: dto.description ?? null,
        required: dto.required,
        options: withIds(dto.options),
        rows: withIds(dto.rows),
        validation: dto.validation ?? null,
      });
      checkQuestion(question);
      const siblings = await this.questionsIn(tx, dto.sectionId);
      await this.assertRoom(tx, formId);
      await tx.save(Question, place(siblings, question, dto.order));
      return { id: question.id };
    });
  }

  updateQuestion(
    user: User,
    formId: number,
    questionId: number,
    ifMatch: number | null,
    dto: UpdateQuestion,
  ) {
    return this.edit(user, formId, ifMatch, async (tx) => {
      const q = await tx.findOneBy(Question, { id: questionId, formId });
      if (!q) throw questionNotFound();
      const before = q.options;
      applyQuestionPatch(q, dto);
      assertOptionsKept(
        await tx.findBy(LogicRule, { formId, sourceQuestionId: q.id }),
        before,
        q,
      );
      await tx.save(Question, q);
      return toQuestion(q);
    });
  }

  deleteQuestion(
    user: User,
    formId: number,
    questionId: number,
    ifMatch: number | null,
  ) {
    return this.edit(user, formId, ifMatch, async (tx) => {
      const q = await tx.findOneBy(Question, { id: questionId, formId });
      if (!q) throw questionNotFound();
      await assertNotReferenced(tx, formId, [q.id]);
      await tx.delete(Question, q.id);
      await tx.save(Question, compact(await this.questionsIn(tx, q.sectionId)));
    });
  }

  duplicateQuestion(user: User, formId: number, questionId: number) {
    return this.edit(user, formId, undefined, async (tx) => {
      const q = await tx.findOneBy(Question, { id: questionId, formId });
      if (!q) throw questionNotFound();
      await this.assertRoom(tx, formId);
      const copy = tx.create(Question, {
        formId,
        sectionId: q.sectionId,
        type: q.type,
        title: q.title,
        description: q.description,
        required: q.required,
        validation: q.validation,
        options: copyChoices(q.options),
        rows: copyChoices(q.rows),
      });
      const siblings = await this.questionsIn(tx, q.sectionId);
      // 원본 바로 아래에 둔다
      await tx.save(
        Question,
        place(siblings, copy, siblings.findIndex((s) => s.id === q.id) + 1),
      );
      return { id: copy.id };
    });
  }

  /** 질문을 통째로 다시 배치한다. `ifMatch`가 낡았거나 목록이 현재 질문과 다르면 화면이 오래된 것이라 409 */
  reorderQuestions(
    user: User,
    formId: number,
    ifMatch: number | null,
    { items }: ReorderQuestions,
  ) {
    return this.edit(user, formId, ifMatch, async (tx) => {
      const [all, sections] = await Promise.all([
        tx.findBy(Question, { formId }),
        tx.findBy(FormSection, { formId }),
      ]);
      applyOrder(all, new Set(sections.map((s) => s.id)), items);
      await tx.save(Question, all);
      // 섹션이 바뀐 질문 때문에 분기가 자기 섹션·앞 섹션을 가리키게 될 수 있다
      await recheckLogic(tx, formId);
    });
  }

  /**
   * 편집 가능한 폼에 대한 변경을 한 트랜잭션으로 실행하고 폼 revision을 올린다.
   * `ifMatch`가 `undefined`면 확인하지 않고, `null`(헤더 없음·형식 오류)이면 428이다.
   * 폼 행을 잠가서 같은 폼의 순서 변경이 서로 엇갈리지 않게 한다.
   */
  async edit<T>(
    user: User,
    formId: number,
    ifMatch: number | null | undefined,
    fn: (tx: EntityManager) => Promise<T>,
  ): Promise<{ result: T; revision: number }> {
    // 멤버가 아니면 If-Match보다 먼저 404를 줘서 폼이 있는지 드러내지 않는다
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    requireIfMatch(ifMatch);
    return this.dataSource.transaction(async (tx) => {
      const form = await lockForm(tx, formId);
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      // 게시 후에는 일시정지해야 고칠 수 있고, 재개하면 새 버전이 발행된다 (publishing/)
      if (form.status !== 'DRAFT' && form.status !== 'PAUSED') {
        throw new ConflictException({
          code: 'PUBLISHED_IMMUTABLE',
          message: '게시된 폼은 일시정지한 뒤에 구조를 고칠 수 있습니다',
        });
      }
      if (ifMatch !== undefined) await assertRevision(tx, form, ifMatch);
      const result = await fn(tx);
      await tx.update(Form, formId, {
        updatedById: user.id,
        revision: () => 'revision + 1',
      });
      return { result, revision: form.revision + 1 };
    });
  }

  private sections(tx: EntityManager, formId: number) {
    return tx.find(FormSection, {
      where: { formId },
      order: { position: 'ASC', id: 'ASC' },
    });
  }

  private questionsIn(tx: EntityManager, sectionId: number) {
    return tx.find(Question, {
      where: { sectionId },
      order: { position: 'ASC', id: 'ASC' },
    });
  }

  private async assertRoom(tx: EntityManager, formId: number) {
    if ((await tx.countBy(Question, { formId })) >= MAX_QUESTIONS) {
      throw limitExceeded('질문', MAX_QUESTIONS);
    }
  }
}
