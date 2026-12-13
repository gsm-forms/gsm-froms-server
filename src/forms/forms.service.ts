import {
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { LogicRule } from '../logic/logic-rule.entity.js';
import { FormSection } from '../questions/form-section.entity.js';
import { Question } from '../questions/question.entity.js';
import { Page } from '../http/page.js';
import type { User } from '../users/user.entity.js';
import { FormAccess, formNotFound } from './form-access.service.js';
import { type FormRole, FormMember } from './form-member.entity.js';
import { Form } from './form.entity.js';
import { toCreated, toDetail, toSummary } from './form.view.js';
import type { CreateForm, ListForms, UpdateForm } from './forms.schema.js';

@Injectable()
export class FormsService {
  constructor(
    @InjectRepository(Form) private readonly forms: Repository<Form>,
    @InjectRepository(FormMember)
    private readonly members: Repository<FormMember>,
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  /** DRAFT 폼을 만들고 만든 사람을 OWNER로 넣는다 */
  create(user: User, { title, description }: CreateForm) {
    return this.dataSource.transaction(async (tx) => {
      const form = await tx.save(
        Form,
        tx.create(Form, { title, description: description ?? null }),
      );
      await tx.insert(FormMember, {
        formId: form.id,
        userId: user.id,
        role: 'OWNER',
      });
      return toCreated(form);
    });
  }

  async list(user: User, query: ListForms) {
    const { scope, status, keyword, page, size } = query;
    const qb = this.members
      .createQueryBuilder('m')
      .innerJoinAndSelect('m.form', 'f')
      .where('m.userId = :userId', { userId: user.id });
    if (scope === 'owned') qb.andWhere("m.role = 'OWNER'");
    if (scope === 'shared') qb.andWhere("m.role <> 'OWNER'");
    if (status) qb.andWhere('f.status = :status', { status });
    if (keyword) {
      qb.andWhere('f.title LIKE :keyword', {
        keyword: `%${keyword.replace(/[\\%_]/g, '\\$&')}%`,
      });
    }
    const [rows, totalCount] = await qb
      .orderBy('f.updatedAt', 'DESC')
      .addOrderBy('f.id', 'DESC')
      .offset((page - 1) * size) // ManyToOne 조인이라 skip/take의 DISTINCT 서브쿼리가 필요 없다
      .limit(size)
      .getManyAndCount();
    return new Page(
      rows.map((m) => toSummary(m.form, m.role)),
      { page, size, totalCount },
    );
  }

  async detail(user: User, formId: number) {
    const role = await this.access.require(formId, user);
    return this.load(formId, role);
  }

  /** `revision`(If-Match)이 현재 값일 때만 수정한다. 그 사이 다른 곳에서 고쳤으면 409 */
  async update(
    user: User,
    formId: number,
    revision: number | null,
    dto: UpdateForm,
  ) {
    // 멤버가 아니면 If-Match보다 먼저 404를 줘서 폼이 있는지 드러내지 않는다
    const role = await this.access.require(formId, user, 'OWNER', 'EDITOR');
    if (revision === null) {
      throw new HttpException(
        {
          code: 'PRECONDITION_REQUIRED',
          message: 'If-Match 헤더에 GET으로 받은 ETag가 필요합니다',
        },
        HttpStatus.PRECONDITION_REQUIRED,
      );
    }
    const { affected } = await this.forms
      .createQueryBuilder()
      .update(Form)
      .set({ ...dto, revision: () => 'revision + 1' })
      .where('id = :formId AND revision = :revision', { formId, revision })
      .execute();
    if (!affected) {
      // 그 사이 삭제됐으면 충돌이 아니라 404
      if (!(await this.forms.existsBy({ id: formId }))) throw formNotFound();
      throw new ConflictException({
        code: 'REVISION_CONFLICT',
        message:
          '다른 곳에서 먼저 수정했습니다. 새로 불러온 뒤 다시 시도하세요',
      });
    }
    return this.load(formId, role);
  }

  async remove(user: User, formId: number): Promise<void> {
    await this.access.require(formId, user, 'OWNER');
    // shortcut: 응답 테이블이 아직 없어 HAS_RESPONSES(409)를 확인하지 못함, #15에서 응답 저장을 넣을 때 함께 막는다
    await this.forms.delete({ id: formId });
  }

  /** 폼과 섹션·질문을 한 트랜잭션(REPEATABLE READ 스냅샷)에서 읽어 본문과 ETag가 같은 시점이 되게 한다 */
  private load(formId: number, role: FormRole) {
    return this.dataSource.transaction(async (tx) => {
      const form = await tx.findOneBy(Form, { id: formId });
      if (!form) throw formNotFound();
      const sections = await tx.find(FormSection, {
        where: { formId },
        order: { position: 'ASC', id: 'ASC' },
      });
      // 섹션 순서 → 섹션 안 순서로 정렬해서 내려준다
      const questions = await tx
        .createQueryBuilder(Question, 'q')
        .innerJoin('q.section', 's')
        .where('q.formId = :formId', { formId })
        .orderBy('s.position', 'ASC')
        .addOrderBy('q.position', 'ASC')
        .addOrderBy('q.id', 'ASC')
        .getMany();
      const rules = await tx.find(LogicRule, {
        where: { formId },
        order: { position: 'ASC' },
      });
      return { form, view: toDetail(form, role, sections, questions, rules) };
    });
  }
}
