import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { StorageDisk } from '@nestjs/storage';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { storageKey } from '../files/file-url.js';
import { StoredFile } from '../files/file.entity.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { loadContent } from '../forms/form-content.js';
import { FormMember } from '../forms/form-member.entity.js';
import { Form } from '../forms/form.entity.js';
import type { CreateForm } from '../forms/forms.schema.js';
import { toCover, toCreated } from '../forms/form.view.js';
import { LogicRule } from '../logic/logic-rule.entity.js';
import { toRule } from '../logic/logic.view.js';
import { FormSection } from '../questions/form-section.entity.js';
import { Question } from '../questions/question.entity.js';
import { toQuestion, toSection } from '../questions/questions.view.js';
import { checkAnswers } from '../responses/responses.rules.js';
import type { Submit } from '../responses/responses.schema.js';
import { requireEnrolled } from '../users/require-role.js';
import type { User } from '../users/user.entity.js';
import { Template, type TemplateContent } from './template.entity.js';
import type {
  Duplicate,
  FromTemplate,
  SaveTemplate,
} from './templates.schema.js';

@Injectable()
export class TemplatesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
    private readonly disk: StorageDisk,
  ) {}

  async list(user: User) {
    const rows = await this.dataSource.getRepository(Template).find({
      select: { id: true, name: true, createdAt: true },
      where: { ownerId: user.id },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    return rows.map(({ id, name, createdAt }) => ({ id, name, createdAt }));
  }

  async save(user: User, formId: number, { name }: SaveTemplate) {
    await this.access.require(formId, user, 'OWNER');
    return this.dataSource.transaction(async (tx) => {
      const { content } = await this.read(tx, formId);
      // 파일 행이 없어 정리 작업이 지우지 않는다. 원본 폼이 지워져도 남는다
      // 템플릿을 지울 때 함께 지운다 (TemplateEditorService)
      const cover = content.cover && (await this.copyCover(content.cover));
      const { id } = await tx.save(Template, {
        ownerId: user.id,
        name,
        content: { ...content, cover },
      });
      return { templateId: id };
    });
  }

  /** 남의 템플릿은 있는지도 알려주지 않는다. description을 보내면 템플릿의 설명 대신 쓴다 */
  async createForm(
    user: User,
    templateId: number,
    {
      title,
      description,
      kind,
    }: FromTemplate & Pick<CreateForm, 'description' | 'kind'>,
  ) {
    requireEnrolled(user);
    return this.dataSource.transaction(async (tx) => {
      const template = await tx.findOneBy(Template, {
        id: templateId,
        ownerId: user.id,
      });
      if (!template) throw new NotFoundException('템플릿을 찾을 수 없습니다');
      return this.create(tx, user, title, {
        ...template.content,
        description: description ?? template.content.description,
        settings: {
          ...template.content.settings,
          ...(kind && { kind }),
        },
      });
    });
  }

  async duplicate(user: User, formId: number, dto: Duplicate) {
    requireEnrolled(user);
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    return this.dataSource.transaction(async (tx) => {
      const { content } = await this.read(tx, formId);
      // 120자에 맞춰 자르다 반쪽만 남은 이모지는 뺀다
      const base = content.title.slice(0, 115).replace(/[\uD800-\uDBFF]$/, '');
      const title = dto.title ?? `${base} (사본)`;
      return this.create(tx, user, title, content);
    });
  }

  /** 지금 편집 중인 내용을 응답 화면 모양으로 돌려준다. `version`은 폼 revision이다 */
  async preview(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    return this.dataSource.transaction(async (tx) => {
      const { form, content } = await this.read(tx, formId);
      const { settings, cover, ...body } = content;
      return {
        // 테스트 응답을 저장하지 않아 서버는 이 값을 보관하거나 검사하지 않는다
        previewToken: randomUUID(),
        form: {
          formId,
          version: form.revision,
          ...body,
          ...(cover && { cover: toCover(form)! }),
          respondent: { name: user.name, studentNumber: user.studentNumber },
          kind: form.kind,
          anonymity: settings.anonymity,
          voteMode: settings.voteMode,
          submitted: false,
          closeAt: form.closeAt,
        },
      };
    });
  }

  /** 실제 제출과 같은 검증만 하고 저장하지 않는다. 그래서 통계·제출 현황·정원에 남지 않는다 */
  async testSubmit(user: User, formId: number, dto: Submit) {
    const { form } = await this.preview(user, formId);
    if (dto.version !== form.version) {
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: '폼이 바뀌었습니다. 미리보기를 다시 열어 주세요',
      });
    }
    checkAnswers(form, dto.answers);
    return { isTest: true };
  }

  /** 한 트랜잭션(REPEATABLE READ 스냅샷)에서 읽는다 */
  private async read(tx: EntityManager, formId: number) {
    const form = await tx.findOneBy(Form, { id: formId });
    if (!form) throw formNotFound();
    const { sections, questions, rules } = await loadContent(tx, formId);
    const cover = form.coverFileId
      ? await tx.findOneBy(StoredFile, { id: form.coverFileId })
      : null;
    const content: TemplateContent = {
      title: form.title,
      description: form.description,
      ...(cover && {
        cover: { fileId: cover.id, name: cover.name, size: cover.size },
      }),
      sections: sections.map(toSection),
      questions: questions.map(toQuestion),
      logic: rules.map(toRule),
      settings: {
        kind: form.kind,
        visibility: form.visibility,
        anonymity: form.anonymity,
        resultVisibility: form.resultVisibility,
        allowEdit: form.allowEdit,
        voteMode: form.voteMode,
      },
    };
    return { form, content };
  }

  /** 저장소의 표지를 새 id로 복사한다. 폼·템플릿마다 사본을 가져 서로의 삭제에 영향받지 않는다 */
  private async copyCover(cover: NonNullable<TemplateContent['cover']>) {
    const fileId = randomUUID();
    await this.disk.copy(storageKey(cover.fileId), storageKey(fileId));
    return { ...cover, fileId };
  }

  /**
   * 내용을 새 DRAFT 폼으로 만들고 만든 사람만 OWNER로 넣는다.
   * 섹션·질문 id는 새로 생기므로 분기가 가리키는 id를 옮긴다. 선택지 id는 폼 안에서만 쓰여 그대로 둔다
   */
  private async create(
    tx: EntityManager,
    user: User,
    title: string,
    content: TemplateContent,
  ) {
    const { description, sections, questions, logic, settings } = content;
    const cover = content.cover && (await this.copyCover(content.cover));
    const form = await tx.save(
      Form,
      tx.create(Form, {
        ...settings,
        title,
        description,
        coverFileId: cover?.fileId,
      }),
    );
    const formId = form.id;
    if (cover) {
      await tx.insert(StoredFile, {
        id: cover.fileId,
        formId,
        questionId: null,
        uploaderId: user.id,
        name: cover.name,
        size: cover.size,
        createdAt: new Date(),
      });
    }
    await tx.insert(FormMember, { formId, userId: user.id, role: 'OWNER' });
    const sectionIds = new Map<number, number>();
    for (const { id, order, ...section } of sections) {
      const saved = await tx.save(FormSection, {
        ...section,
        formId,
        position: order,
      });
      sectionIds.set(id, saved.id);
    }
    const questionIds = new Map<number, number>();
    for (const { id, order, sectionId, options, rows, ...q } of questions) {
      const saved = await tx.save(Question, {
        ...q,
        formId,
        sectionId: sectionIds.get(sectionId)!,
        options: options.length ? options : null,
        rows: rows.length ? rows : null,
        position: order,
      });
      questionIds.set(id, saved.id);
    }
    if (logic.length) {
      await tx.insert(
        LogicRule,
        logic.map((r, position) => ({
          ...r,
          formId,
          position,
          sourceQuestionId: questionIds.get(r.sourceQuestionId)!,
          targetId:
            r.action === 'SUBMIT'
              ? null
              : (r.action === 'SHOW' ? questionIds : sectionIds).get(
                  r.targetId!,
                )!,
        })),
      );
    }
    return toCreated(form);
  }
}
