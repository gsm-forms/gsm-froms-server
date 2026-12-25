import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
import { DataSource, type EntityManager } from 'typeorm';
import { storageKey } from '../files/file-url.js';
import { requireIfMatch, revisionConflict } from '../forms/form-edit.js';
import {
  assertOptionsKept,
  checkLogic,
  referencedByLogic,
} from '../logic/logic.rules.js';
import type { SaveLogic } from '../logic/logic.schema.js';
import type { FormSection } from '../questions/form-section.entity.js';
import type { Question } from '../questions/question.entity.js';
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
} from '../questions/questions.rules.js';
import type {
  CreateQuestion,
  CreateSection,
  ReorderQuestions,
  UpdateQuestion,
  UpdateSection,
} from '../questions/questions.schema.js';
import { toQuestion, toSection } from '../questions/questions.view.js';
import type { User } from '../users/user.entity.js';
import { Template } from './template.entity.js';
import type { UpdateTemplate } from './templates.schema.js';

const templateNotFound = () =>
  new NotFoundException('템플릿을 찾을 수 없습니다');

/**
 * 템플릿 내용(JSON)을 폼의 섹션·질문 행과 같은 모양으로 펼친 것. 폼 편집(QuestionsService)의 규칙을 그대로 쓰려고 둔다.
 * 배열은 늘 화면 순서(섹션 → position)다
 */
interface Draft {
  name: string;
  description: string | null;
  sections: FormSection[];
  questions: Question[];
  logic: Template['content']['logic'];
  nextIds: { section: number; question: number };
}

const maxId = (list: { id: number }[]) => Math.max(0, ...list.map((x) => x.id));

const toDraft = ({ name, content }: Template): Draft => ({
  name,
  description: content.description,
  sections: content.sections.map(
    ({ order, ...s }) => ({ ...s, position: order }) as FormSection,
  ),
  questions: content.questions.map(
    ({ order, options, rows, ...q }) =>
      ({
        ...q,
        options: options.length ? options : null,
        rows: rows.length ? rows : null,
        position: order,
      }) as Question,
  ),
  logic: content.logic,
  nextIds: content.nextIds ?? {
    section: maxId(content.sections) + 1,
    question: maxId(content.questions) + 1,
  },
});

function sort(draft: Draft) {
  draft.sections.sort((a, b) => a.position - b.position);
  const at = new Map(draft.sections.map((s, i) => [s.id, i]));
  draft.questions.sort(
    (a, b) =>
      at.get(a.sectionId)! - at.get(b.sectionId)! || a.position - b.position,
  );
}

const toView = (template: Template) => {
  const { description, sections, questions, logic } = template.content;
  return {
    id: template.id,
    name: template.name,
    description,
    sections,
    questions,
    logic,
    createdAt: template.createdAt,
  };
};

const questionsIn = (draft: Draft, sectionId: number) =>
  draft.questions.filter((q) => q.sectionId === sectionId);

const recheck = ({ logic, questions, sections }: Draft) =>
  checkLogic(
    logic as SaveLogic['rules'],
    questions,
    sections.map((s) => s.id),
    '템플릿',
  );

/** 분기가 가리키는 질문·섹션은 못 지운다 (폼의 assertNotReferenced와 같은 규칙) */
function assertUnused(draft: Draft, questionIds: number[], sectionId?: number) {
  const used = draft.logic.some(
    (r) =>
      questionIds.includes(r.sourceQuestionId) ||
      (r.action === 'SHOW' && questionIds.includes(r.targetId!)) ||
      (r.action === 'GO_TO_SECTION' && r.targetId === sectionId),
  );
  if (used) throw referencedByLogic();
}

function findQuestion(draft: Draft, questionId: number) {
  const q = draft.questions.find((q) => q.id === questionId);
  if (!q) throw questionNotFound();
  return q;
}

function assertRoom(draft: Draft) {
  if (draft.questions.length >= MAX_QUESTIONS) {
    throw limitExceeded('질문', MAX_QUESTIONS, '템플릿');
  }
}

/** 템플릿 조회·편집·삭제. 만든 사람만 다루고, 남의 템플릿은 404다 */
@Injectable()
export class TemplateEditorService {
  private readonly logger = new Logger(TemplateEditorService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly disk: StorageDisk,
  ) {}

  async detail(user: User, templateId: number) {
    const template = await this.find(this.dataSource.manager, user, templateId);
    return { revision: template.revision, result: toView(template) };
  }

  update(
    user: User,
    templateId: number,
    ifMatch: number | null,
    { name, description }: UpdateTemplate,
  ) {
    return this.edit(user, templateId, ifMatch, (draft, template) => {
      if (name !== undefined) draft.name = name;
      if (description !== undefined) draft.description = description;
      return () => toView(template);
    });
  }

  async remove(user: User, templateId: number): Promise<void> {
    const cover = await this.dataSource.transaction(async (tx) => {
      const { content } = await this.find(tx, user, templateId, true);
      await tx.delete(Template, templateId);
      return content.cover;
    });
    // 행을 지운 뒤라 실패해도 남는 건 아무도 안 쓰는 파일뿐이다
    if (cover) {
      await this.disk
        .delete(storageKey(cover.fileId))
        .catch((error) => this.logger.warn(`표지 사본 삭제 실패: ${error}`));
    }
  }

  createSection(user: User, templateId: number, dto: CreateSection) {
    return this.edit(user, templateId, undefined, (draft) => {
      if (draft.sections.length >= MAX_SECTIONS) {
        throw limitExceeded('섹션', MAX_SECTIONS, '템플릿');
      }
      const section = {
        id: draft.nextIds.section++,
        title: dto.title,
        description: dto.description ?? null,
      } as FormSection;
      place(draft.sections, section, dto.order);
      draft.sections.push(section);
      return () => ({ id: section.id });
    });
  }

  updateSection(
    user: User,
    templateId: number,
    sectionId: number,
    ifMatch: number | null,
    dto: UpdateSection,
  ) {
    return this.edit(user, templateId, ifMatch, (draft) => {
      const section = draft.sections.find((s) => s.id === sectionId);
      if (!section) throw sectionNotFound();
      if (dto.title !== undefined) section.title = dto.title;
      if (dto.description !== undefined) section.description = dto.description;
      if (dto.order !== undefined) {
        place(draft.sections, section, dto.order);
        sort(draft);
        recheck(draft);
      }
      return () => toSection(section);
    });
  }

  deleteSection(
    user: User,
    templateId: number,
    sectionId: number,
    ifMatch: number | null,
  ) {
    return this.edit(user, templateId, ifMatch, (draft) => {
      if (!draft.sections.some((s) => s.id === sectionId)) {
        throw sectionNotFound();
      }
      const ids = questionsIn(draft, sectionId).map((q) => q.id);
      assertUnused(draft, ids, sectionId);
      draft.sections = compact(
        draft.sections.filter((s) => s.id !== sectionId),
      );
      draft.questions = draft.questions.filter(
        (q) => q.sectionId !== sectionId,
      );
      return () => undefined;
    });
  }

  createQuestion(user: User, templateId: number, dto: CreateQuestion) {
    return this.edit(user, templateId, undefined, (draft) => {
      if (!draft.sections.some((s) => s.id === dto.sectionId)) {
        throw sectionNotFound();
      }
      const question = {
        id: draft.nextIds.question++,
        sectionId: dto.sectionId,
        type: dto.type,
        title: dto.title,
        description: dto.description ?? null,
        required: dto.required,
        options: withIds(dto.options),
        rows: withIds(dto.rows),
        validation: dto.validation ?? null,
      } as Question;
      checkQuestion(question);
      assertRoom(draft);
      place(questionsIn(draft, dto.sectionId), question, dto.order);
      draft.questions.push(question);
      return () => ({ id: question.id });
    });
  }

  updateQuestion(
    user: User,
    templateId: number,
    questionId: number,
    ifMatch: number | null,
    dto: UpdateQuestion,
  ) {
    return this.edit(user, templateId, ifMatch, (draft) => {
      const q = findQuestion(draft, questionId);
      const before = q.options;
      applyQuestionPatch(q, dto);
      assertOptionsKept(draft.logic, before, q);
      return () => toQuestion(q);
    });
  }

  deleteQuestion(
    user: User,
    templateId: number,
    questionId: number,
    ifMatch: number | null,
  ) {
    return this.edit(user, templateId, ifMatch, (draft) => {
      const q = findQuestion(draft, questionId);
      assertUnused(draft, [q.id]);
      draft.questions = draft.questions.filter((other) => other !== q);
      compact(questionsIn(draft, q.sectionId));
      return () => undefined;
    });
  }

  duplicateQuestion(user: User, templateId: number, questionId: number) {
    return this.edit(user, templateId, undefined, (draft) => {
      const q = findQuestion(draft, questionId);
      assertRoom(draft);
      const copy: Question = Object.assign({}, q, {
        id: draft.nextIds.question++,
        options: copyChoices(q.options),
        rows: copyChoices(q.rows),
      });
      const siblings = questionsIn(draft, q.sectionId);
      // 원본 바로 아래에 둔다
      place(siblings, copy, siblings.indexOf(q) + 1);
      draft.questions.push(copy);
      return () => ({ id: copy.id });
    });
  }

  reorderQuestions(
    user: User,
    templateId: number,
    ifMatch: number | null,
    { items }: ReorderQuestions,
  ) {
    return this.edit(user, templateId, ifMatch, (draft) => {
      const sectionIds = new Set(draft.sections.map((s) => s.id));
      applyOrder(draft.questions, sectionIds, items, '템플릿');
      sort(draft);
      recheck(draft);
      return () => undefined;
    });
  }

  saveLogic(
    user: User,
    templateId: number,
    ifMatch: number | null,
    { rules }: SaveLogic,
  ) {
    return this.edit(user, templateId, ifMatch, (draft) => {
      draft.logic = rules;
      recheck(draft);
      return () => undefined;
    });
  }

  private async find(tx: EntityManager, user: User, id: number, lock = false) {
    const template = await tx.findOne(Template, {
      where: { id, ownerId: user.id },
      ...(lock && { lock: { mode: 'pessimistic_write' as const } }),
    });
    if (!template) throw templateNotFound();
    return template;
  }

  /**
   * 템플릿 행을 잠그고 고친 뒤 revision을 올린다. If-Match 규칙은 폼 편집과 같다.
   * `fn`이 돌려준 함수는 고친 내용을 반영한 뒤에 불러 응답을 만든다
   */
  private async edit<T>(
    user: User,
    templateId: number,
    ifMatch: number | null | undefined,
    fn: (draft: Draft, template: Template) => () => T,
  ): Promise<{ result: T; revision: number }> {
    // 남의 템플릿이면 If-Match보다 먼저 404
    await this.find(this.dataSource.manager, user, templateId);
    requireIfMatch(ifMatch);
    return this.dataSource.transaction(async (tx) => {
      const template = await this.find(tx, user, templateId, true);
      if (ifMatch !== undefined && ifMatch !== template.revision) {
        // 고치는 사람이 만든 사람뿐이라 폼과 달리 details(마지막 수정자)는 없다
        throw revisionConflict();
      }
      const draft = toDraft(template);
      sort(draft);
      const respond = fn(draft, template);
      sort(draft);
      template.name = draft.name;
      template.content = {
        ...template.content,
        description: draft.description,
        sections: draft.sections.map(toSection),
        questions: draft.questions.map(toQuestion),
        logic: draft.logic,
        nextIds: draft.nextIds,
      };
      template.revision += 1;
      await tx.save(Template, template);
      return { result: respond(), revision: template.revision };
    });
  }
}
