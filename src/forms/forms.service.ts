import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { isCoverOf } from '../files/attach-files.js';
import { Page } from '../http/page.js';
import { FormAudience } from '../publishing/form-audience.entity.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { rosterWhere } from '../roster/roster-match.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { ineligibleReason } from '../users/profile.js';
import { requireStudent } from '../users/require-role.js';
import type { User } from '../users/user.entity.js';
import { FormAccess, formNotFound } from './form-access.service.js';
import { loadContent } from './form-content.js';
import { type FormRole, FormMember } from './form-member.entity.js';
import { Form } from './form.entity.js';
import { toCreated, toDetail, toSummary } from './form.view.js';
import type {
  CreateForm,
  ListForms,
  ListListed,
  UpdateForm,
} from './forms.schema.js';
import { assertRevision, lockForm, requireIfMatch } from './form-edit.js';
import { escapeLike } from '../config/db.js';

@Injectable()
export class FormsService {
  constructor(
    @InjectRepository(FormMember)
    private readonly members: Repository<FormMember>,
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  /** DRAFT 폼을 만들고 만든 사람을 OWNER로 넣는다 */
  create(
    user: User,
    { title, description, kind }: Omit<CreateForm, 'templateId'>,
  ) {
    requireStudent(user);
    return this.dataSource.transaction(async (tx) => {
      const form = await tx.save(
        Form,
        tx.create(Form, { title, description: description ?? null, kind }),
      );
      await tx.insert(FormMember, {
        formId: form.id,
        userId: user.id,
        role: 'OWNER',
      });
      return toCreated(form);
    });
  }

  /** 내가 응답 대상인 LISTED 폼 중 지금 응답을 받는 것. 조건은 openForm·isTargeted와 같아야 한다 */
  async listListed(user: User, { page, size }: ListListed) {
    const empty = new Page([], { page, size, totalCount: 0 });
    if (ineligibleReason(user)) return empty;
    const student = await this.dataSource
      .getRepository(RosterStudent)
      .findOneBy(rosterWhere(user));
    const qb = this.dataSource
      .getRepository(Form)
      .createQueryBuilder('f')
      .innerJoin(
        FormVersion,
        'v',
        'v.formId = f.id AND v.version = (SELECT MAX(x.version) FROM form_versions x WHERE x.formId = f.id)',
      )
      .leftJoin(FormAudience, 'a', 'a.formId = f.id')
      .leftJoin(FormSubmission, 's', 's.formId = f.id AND s.userId = :userId', {
        userId: user.id,
      })
      // 제목은 편집 중인 것이 아니라 게시한 것
      .addSelect("v.content->>'$.title'", 'title')
      .addSelect('s.userId', 'submitterId')
      .where("f.visibility = 'LISTED'")
      // effectiveStatus가 PUBLISHED인 것
      .andWhere(
        "(f.status = 'PUBLISHED' OR (f.status = 'SCHEDULED' AND f.openAt <= :now))",
        { now: new Date() },
      )
      .andWhere('(f.closeAt IS NULL OR f.closeAt > :now)')
      .andWhere(
        "(a.formId IS NULL OR a.type = 'ALL' OR JSON_CONTAINS(a.studentIds, :studentId))",
        { studentId: JSON.stringify(student?.id ?? null) },
      );
    const totalCount = await qb.getCount();
    const { entities, raw } = await qb
      .orderBy('f.openAt', 'DESC')
      .addOrderBy('f.id', 'DESC')
      .offset((page - 1) * size) // 조인이 폼당 한 행이라 skip/take가 필요 없다
      .limit(size)
      .getRawAndEntities<{ title: string; submitterId: number | null }>();
    return new Page(
      entities.map((form, i) => ({
        id: form.id,
        title: raw[i].title,
        kind: form.kind,
        voteMode: form.voteMode,
        closeAt: form.closeAt,
        submitted: raw[i].submitterId !== null,
      })),
      { page, size, totalCount },
    );
  }

  async list(user: User, query: ListForms) {
    const { scope, status, keyword, page, size } = query;
    const qb = this.members
      .createQueryBuilder('m')
      .innerJoinAndSelect('m.form', 'f')
      .where('m.userId = :userId', { userId: user.id });
    // 재학생이 아니면 공유받은 폼에 접근할 수 없다 (FormAccess)
    if (scope === 'owned' || ineligibleReason(user)) {
      qb.andWhere("m.role = 'OWNER'");
    }
    if (scope === 'shared') qb.andWhere("m.role <> 'OWNER'");
    if (status) qb.andWhere('f.status = :status', { status });
    if (keyword) {
      qb.andWhere('f.title LIKE :keyword', {
        keyword: `%${escapeLike(keyword)}%`,
      });
    }
    const [rows, totalCount] = await qb
      .orderBy('f.updatedAt', 'DESC')
      .addOrderBy('f.id', 'DESC')
      .offset((page - 1) * size) // ManyToOne 조인이라 skip/take의 DISTINCT 서브쿼리가 필요 없다
      .limit(size)
      .getManyAndCount();
    const counts = await this.responseCounts(rows.map((m) => m.formId));
    return new Page(
      rows.map((m) => toSummary(m.form, m.role, counts.get(m.formId) ?? 0)),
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
    requireIfMatch(revision);
    await this.dataSource.transaction(async (tx) => {
      const form = await lockForm(tx, formId);
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      // 제목·설명도 게시 버전에 들어가므로 질문 편집(QuestionsService.edit)처럼 DRAFT·PAUSED에서만 고친다
      if (form.status !== 'DRAFT' && form.status !== 'PAUSED') {
        throw new ConflictException({
          code: 'PUBLISHED_IMMUTABLE',
          message: '게시된 폼은 일시정지한 뒤에 고칠 수 있습니다',
        });
      }
      await assertRevision(tx, form, revision!);
      // 쓰지 않는 표지 정리(FilesService)와 같은 폼 잠금 안이라 확인한 표지가 그 사이 지워지지 않는다
      if (dto.coverFileId && !(await isCoverOf(tx, formId, dto.coverFileId))) {
        throw new BadRequestException('이 폼에 올린 표지가 아닙니다');
      }
      await tx.update(Form, formId, {
        ...dto,
        updatedById: user.id,
        revision: () => 'revision + 1',
      });
    });
    return this.load(formId, role);
  }

  async remove(user: User, formId: number): Promise<void> {
    await this.access.require(formId, user, 'OWNER');
    await this.dataSource.transaction(async (tx) => {
      // 제출(공유 잠금)과 신고 접수가 끝난 뒤에 응답·신고를 확인한다
      await tx.findOne(Form, {
        where: { id: formId },
        lock: { mode: 'pessimistic_write' },
      });
      if (await tx.existsBy(FormResponse, { formId })) {
        throw new ConflictException({
          code: 'HAS_RESPONSES',
          message: '응답이 있는 폼은 삭제할 수 없습니다. 대신 보관해 주세요',
        });
      }
      // 신고 기록은 폼과 함께 지워진다. 기각된 신고만 있으면 지워도 된다
      if (
        await tx.existsBy(FormReport, {
          formId,
          status: In(['PENDING', 'SUSPENDED']),
        })
      ) {
        throw new ConflictException({
          code: 'HAS_REPORTS',
          message: '신고를 처리 중인 폼은 삭제할 수 없습니다',
        });
      }
      await tx.delete(Form, { id: formId });
    });
  }

  private async responseCounts(formIds: number[]) {
    if (!formIds.length) return new Map<number, number>();
    const rows = await this.dataSource
      .getRepository(FormResponse)
      .createQueryBuilder('r')
      .select('r.formId', 'formId')
      .addSelect('COUNT(*)', 'count')
      .where('r.formId IN (:...formIds)', { formIds })
      .groupBy('r.formId')
      .getRawMany<{ formId: number; count: string }>();
    return new Map(rows.map((r) => [r.formId, Number(r.count)]));
  }

  /** 폼과 섹션·질문을 한 트랜잭션(REPEATABLE READ 스냅샷)에서 읽어 본문과 ETag가 같은 시점이 되게 한다 */
  private load(formId: number, role: FormRole) {
    return this.dataSource.transaction(async (tx) => {
      const form = await tx.findOneBy(Form, { id: formId });
      if (!form) throw formNotFound();
      const { sections, questions, rules } = await loadContent(tx, formId);
      return { form, view: toDetail(form, role, sections, questions, rules) };
    });
  }
}
