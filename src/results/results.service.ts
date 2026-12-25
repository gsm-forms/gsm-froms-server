import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import {
  DataSource,
  type EntityManager,
  IsNull,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
} from 'typeorm';
import { linkedStudents } from '../discord/linked-students.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { Page } from '../http/page.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { assertNotVote, votesSealed } from '../publishing/publishing.rules.js';
import { PublishingService } from '../publishing/publishing.service.js';
import { submittedStudentIds } from '../publishing/submitted-students.js';
import { isTargeted } from '../publishing/targeted.js';
import { CanceledResponse } from '../responses/canceled-response.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { targetStudents } from '../publishing/target-students.js';
import { lastDmStatuses } from '../reminders/last-dm-status.js';
import type { RosterStudent } from '../roster/roster-student.entity.js';
import { rosterState, rosterUnverified } from '../roster/roster-state.js';
import type { User } from '../users/user.entity.js';
import { toCsv, toTable, toXlsx } from './export.rules.js';
import { ResultExport } from './result-export.entity.js';
import {
  changeHistory,
  kstDayStart,
  matchesSearch,
  MIN_GROUP,
  responseStatus,
  statistics,
} from './results.rules.js';
import type {
  CreateExport,
  ListResponses,
  NonSubmitters,
  ResultVisibility,
} from './results.schema.js';
import { openResults } from '../publishing/public-results.js';

const EXPORT_TTL_MS = 24 * 3_600_000;

const exportExpired = () =>
  new GoneException({
    code: 'EXPORT_EXPIRED',
    message: '파일의 다운로드 기간이 만료됐어요',
  });

const exportNotAllowed = (message: string) =>
  new ForbiddenException({ code: 'EXPORT_NOT_ALLOWED', message });

/** 검색에 맞는 응답만. 이름·학번은 실명 폼에서만 찾는다 */
const search = (
  versions: FormVersion[],
  responses: FormResponse[],
  filter: { keyword?: string; questionId?: number },
  named: boolean,
) => {
  const contents = new Map(versions.map((v) => [v.version, v.content]));
  return responses.filter((r) =>
    matchesSearch(
      contents.get(r.version)!,
      r.answers,
      filter,
      named && r.respondent
        ? [r.respondent.name ?? '', String(r.respondent.studentNumber)]
        : [],
    ),
  );
};

// DB에서 정렬하면 답(JSON)까지 sort_buffer에 올라 큰 응답에서 'Out of sort memory'가 난다
type Sortable = Pick<CanceledResponse, 'id' | 'submittedAt'>;
const bySubmitted = (a: Sortable, b: Sortable) =>
  a.submittedAt!.getTime() - b.submittedAt!.getTime();
const byId = (a: Sortable, b: Sortable) => a.id.localeCompare(b.id);

// 익명 폼은 respondent 자체를 담지 않는다
const respondentOf = (
  { respondent }: Pick<FormResponse, 'respondent'>,
  named: boolean,
) =>
  named && {
    respondent: respondent && {
      name: respondent.name,
      studentNumber: respondent.studentNumber,
    },
  };
const toRow = (r: FormResponse, named: boolean) => ({
  responseId: r.id,
  version: r.version,
  ...respondentOf(r, named),
  status: responseStatus(r),
  submittedAt: r.submittedAt,
  updatedAt: r.updatedAt ?? r.submittedAt,
  answers: r.answers,
});

// 취소한 응답은 답과 버전을 남기지 않는다
const toCanceledRow = (r: CanceledResponse, named: boolean) => ({
  responseId: r.id,
  version: null,
  ...respondentOf(r, named),
  status: 'CANCELED' as const,
  submittedAt: r.submittedAt!,
  updatedAt: null,
  answers: [],
});

/** 반별 대상·제출 인원. 익명 폼(submitted가 null)은 반별 제출 수로 낸 사람이 좁혀지므로 대상만 센다 */
const classCounts = (
  targets: RosterStudent[],
  submitted: Set<number> | null,
) => {
  const classes = new Map<
    string,
    {
      grade: number | null;
      classNum: number | null;
      targetCount: number;
      submittedCount: number | null;
    }
  >();
  for (const { id, grade, classNum } of targets) {
    const key = `${grade}-${classNum}`;
    const row = classes.get(key) ?? {
      grade,
      classNum,
      targetCount: 0,
      submittedCount: submitted && 0,
    };
    row.targetCount++;
    if (submitted?.has(id)) row.submittedCount!++;
    classes.set(key, row);
  }
  return [...classes.values()];
};

@Injectable()
export class ResultsService {
  private readonly logger = new Logger(ResultsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
    private readonly publishing: PublishingService,
  ) {}

  async list(user: User, formId: number, query: ListResponses) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const { page, size, columns, grade, classNum, status } = query;
    return this.dataSource.transaction(async (tx) => {
      const form = await this.form(tx, formId);
      assertNotVote(form);
      const named = form.anonymity === 'NAMED';
      if (!named && (grade || classNum)) {
        throw new ForbiddenException({
          code: 'ANONYMOUS_FORM',
          message: '익명 폼은 학년·반으로 거를 수 없습니다',
        });
      }
      const inClass = ({ respondent }: Pick<FormResponse, 'respondent'>) =>
        (!grade || respondent?.grade === grade) &&
        (!classNum || respondent?.classNum === classNum);
      const direction = query.sort === 'submittedAt,asc' ? 1 : -1;
      const paged = <T extends FormResponse | CanceledResponse>(found: T[]) =>
        found
          .sort((a, b) => direction * bySubmitted(a, b) || byId(a, b))
          .slice((page - 1) * size, page * size);

      if (status === 'CANCELED') {
        const keyword = query.keyword?.toLowerCase();
        const canceled = await tx.find(CanceledResponse, {
          relations: { respondent: named },
          where: { formId, submittedAt: Not(IsNull()) },
        });
        // 답이 없어 이름·학번으로만 찾는다
        const found = canceled.filter(
          (r) =>
            inClass(r) &&
            !query.questionId &&
            (!keyword ||
              (named &&
                [r.respondent?.name, r.respondent?.studentNumber].some((v) =>
                  String(v ?? '')
                    .toLowerCase()
                    .includes(keyword),
                ))),
        );
        const rows = paged(found).map((r) => toCanceledRow(r, named));
        return new Page(rows, { page, size, totalCount: found.length });
      }

      // shortcut: 답이 JSON이라 전부 읽어 메모리에서 거른다. 1인 1응답이라 전교생 수가 상한이고, 그보다 커지면 SQL로 옮긴다
      const all = await tx.find(FormResponse, {
        relations: { respondent: named },
        where: { formId },
      });
      const versions = await tx.findBy(FormVersion, { formId });
      const found = search(versions, all, query, named).filter(
        (r) => inClass(r) && (!status || responseStatus(r) === status),
      );
      const rows = paged(found).map((r) => {
        const row = toRow(r, named);
        return columns
          ? {
              ...row,
              answers: row.answers.filter((a) =>
                columns.includes(a.questionId),
              ),
            }
          : row;
      });
      return new Page(rows, { page, size, totalCount: found.length });
    });
  }

  async detail(user: User, formId: number, responseId: string) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    return this.dataSource.transaction(async (tx) => {
      const form = await this.form(tx, formId);
      assertNotVote(form);
      const named = form.anonymity === 'NAMED';
      const query = tx
        .createQueryBuilder(FormResponse, 'r')
        .addSelect('r.history')
        .where({ id: responseId, formId });
      if (named) query.leftJoinAndSelect('r.respondent', 'u');
      const found = await query.getOne();
      if (!found) {
        const canceled = await tx.findOne(CanceledResponse, {
          relations: { respondent: named },
          where: { id: responseId, formId, submittedAt: Not(IsNull()) },
        });
        if (!canceled) throw new NotFoundException('응답을 찾을 수 없습니다');
        return {
          ...toCanceledRow(canceled, named),
          questions: [],
          history: [],
        };
      }
      const { content } = await tx.findOneByOrFail(FormVersion, {
        formId,
        version: found.version,
      });
      return {
        ...toRow(found, named),
        // 응답한 게시 버전의 질문
        questions: content.questions,
        history: changeHistory(found),
      };
    });
  }

  async statistics(user: User, formId: number) {
    const role = await this.access.require(formId, user);
    return this.dataSource.transaction(async (tx) => ({
      ...statistics(
        await tx.findBy(FormVersion, { formId }),
        await tx.find(FormResponse, {
          select: { version: true, answers: true },
          where: { formId },
        }),
        role === 'OWNER' || role === 'RESULT_MANAGER',
        votesSealed(await this.form(tx, formId)),
      ),
      todayResponses: await tx.countBy(FormResponse, {
        formId,
        submittedAt: MoreThanOrEqual(kstDayStart(new Date())),
      }),
    }));
  }

  async submissionStatus(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    return this.dataSource.transaction(async (tx) => {
      const form = await this.form(tx, formId);
      const roster = await rosterState(tx);
      if (!roster.syncedAt) throw rosterUnverified();
      const targets = await targetStudents(tx, formId);
      // 익명 폼은 대상을 좁혀 가며 누가 냈는지 알아낼 수 있어, 대상과 대조하지 않고 전체 제출 수만 쓴다
      const submitted =
        form.anonymity === 'NAMED'
          ? new Set(await submittedStudentIds(tx, formId))
          : null;
      const submittedCount = submitted
        ? targets.filter((s) => submitted.has(s.id)).length
        : Math.min(
            await tx.countBy(FormSubmission, { formId }),
            targets.length,
          );
      const linked = await linkedStudents(tx);
      const discordLinkedCount = targets.filter((s) => linked.has(s.id)).length;
      return {
        targetCount: targets.length,
        submittedCount,
        notSubmittedCount: targets.length - submittedCount,
        discordLinkedCount,
        notLinkedCount: targets.length - discordLinkedCount,
        classes: classCounts(targets, submitted),
        rosterSyncedAt: roster.syncedAt,
        rosterStatus: roster.status,
      };
    });
  }

  async nonSubmitters(user: User, formId: number, query: NonSubmitters) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const { grade, classNum, dmStatus: wanted, page, size } = query;
    return this.dataSource.transaction(async (tx) => {
      // 작성자 익명도 미제출자를 빼면 누가 냈는지 드러나므로 실명 폼만 준다
      if ((await this.form(tx, formId)).anonymity !== 'NAMED') {
        throw new ForbiddenException({
          code: 'ANONYMOUS_FORM',
          message: '익명 폼은 미제출자를 볼 수 없습니다',
        });
      }
      // 개인 명단은 오래된 명단(PARTIAL)으로도 내주지 않는다
      if ((await rosterState(tx)).status !== 'VERIFIED') {
        throw rosterUnverified();
      }
      const submitted = new Set(await submittedStudentIds(tx, formId));
      const linked = await linkedStudents(tx);
      const dmStatus = await lastDmStatuses(tx, formId);
      const found = (await targetStudents(tx, formId)).filter(
        (s) =>
          !submitted.has(s.id) &&
          (!grade || s.grade === grade) &&
          (!classNum || s.classNum === classNum) &&
          (!wanted || dmStatus.get(s.id) === wanted),
      );
      const rows = found
        .slice((page - 1) * size, page * size)
        .map(({ id, name, studentNumber }) => ({
          studentId: id,
          name,
          studentNumber,
          discordLinked: linked.has(id),
          lastDmStatus: dmStatus.get(id) ?? null,
        }));
      return new Page(rows, { page, size, totalCount: found.length });
    });
  }

  async setVisibility(
    user: User,
    formId: number,
    revision: number | null,
    dto: ResultVisibility,
  ) {
    await this.access.require(formId, user, 'OWNER');
    const updated = await this.publishing.updateSettings(
      user,
      formId,
      revision,
      {
        resultVisibility: dto.visibility,
        ...(dto.publishAt !== undefined && { resultPublishAt: dto.publishAt }),
      },
    );
    const { resultVisibility, resultPublishAt } = updated.settings;
    return {
      result: { visibility: resultVisibility, publishAt: resultPublishAt },
      revision: updated.revision,
    };
  }

  /**
   * PUBLIC은 누구나, AFTER_CLOSE는 응답 대상만. 폼이 없어도 같은 403이다.
   * 응답을 받는 중에는 집계 변화로 방금 낸 답이 드러나므로 둘 다 마감 뒤에만 연다
   */
  async publicResults(user: User | null, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      const { versions } = await openResults(
        tx,
        await tx.findOneBy(Form, { id: formId }),
        async (form) =>
          form.resultVisibility === 'PUBLIC' ||
          (form.resultVisibility === 'AFTER_CLOSE' &&
            !!user &&
            (await isTargeted(tx, user, formId))),
      );
      const responses = await tx.find(FormResponse, {
        select: { version: true, answers: true },
        where: { formId },
      });
      // 제목도 게시한 것만, 집계는 원문 권한이 없는 사람과 같은 기준으로 숨긴다
      return {
        title: versions[0].content.title,
        ...statistics(versions, responses),
      };
    });
  }

  async createExport(user: User, formId: number, dto: CreateExport) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    return this.dataSource.transaction(async (tx) => {
      const form = await this.form(tx, formId);
      const createdAt = new Date();
      const job = tx.create(ResultExport, {
        id: randomUUID(),
        formId,
        userId: user.id,
        format: dto.format,
        columns: dto.columns ?? null,
        filter: dto.filter ?? null,
        named: form.anonymity === 'NAMED',
        createdAt,
        expiresAt: new Date(createdAt.getTime() + EXPORT_TTL_MS),
      });
      const { versions, rows } = await this.exportRows(tx, form, job);
      const known = new Set(
        versions.flatMap((v) => v.content.questions.map((q) => q.id)),
      );
      const asked = [...(dto.columns ?? []), dto.filter?.questionId ?? []];
      if (asked.flat().some((id) => !known.has(id))) {
        throw new BadRequestException({
          code: 'VALIDATION_FAILED',
          message: '이 폼에 없는 질문입니다',
        });
      }
      // shortcut: 만료 전까지 요청마다 표 전체를 DB에 둔다. 요청이 잦아 용량이 문제되면 파일 저장소로 옮긴다
      job.snapshot = toTable(versions, rows, job.named, job.columns);
      await tx.insert(ResultExport, job);
      this.logger.log(
        `내보내기 요청 export=${job.id} form=${formId} user=${user.id}`,
      );
      return { exportId: job.id, status: 'PENDING' };
    });
  }

  async exportStatus(user: User, formId: number, exportId: string) {
    const { expiresAt } = await this.findExport(user, formId, exportId);
    // 표는 요청할 때 저장해 항상 준비돼 있다
    return { status: 'READY', expiresAt };
  }

  async exportFile(user: User, formId: number, exportId: string) {
    const job = await this.findExport(user, formId, exportId);
    this.assertExportable(
      await this.form(this.dataSource.manager, formId),
      job,
    );
    const exports = this.dataSource.getRepository(ResultExport);
    // 권한 확인 뒤에 만료 정리가 돌았을 수 있다
    const { snapshot: table } = await exports.findOneOrFail({
      select: { id: true, snapshot: true },
      where: { id: job.id },
    });
    if (!table) throw exportExpired();
    const body = job.format === 'CSV' ? toCsv(table) : await toXlsx(table);
    // 파일을 다 만든 뒤, 내주기 전에 기록한다
    await exports.update(job.id, { downloadedAt: new Date() });
    this.logger.log(
      `내보내기 다운로드 export=${job.id} form=${formId} user=${user.id}`,
    );
    return {
      filename: `form-${formId}-responses.${job.format.toLowerCase()}`,
      body,
    };
  }

  @Interval(60 * 60 * 1000)
  async clearExpiredSnapshots() {
    await this.dataSource
      .getRepository(ResultExport)
      .update({ expiresAt: LessThanOrEqual(new Date()) }, { snapshot: null });
  }

  /** 요청할 때와 내려받을 때 같은 규칙으로 막는다 */
  private assertExportable(form: Form, job: ResultExport) {
    if (form.voteMode) {
      throw exportNotAllowed('투표 폼은 내보낼 수 없습니다');
    }
    if (form.anonymity === 'UNLINKED') {
      throw exportNotAllowed('익명 비연결 폼은 내보낼 수 없습니다');
    }
    if (job.named !== (form.anonymity === 'NAMED')) {
      throw exportNotAllowed('익명 설정이 바뀌었습니다. 다시 요청해 주세요');
    }
  }

  private async exportRows(tx: EntityManager, form: Form, job: ResultExport) {
    this.assertExportable(form, job);
    const formId = form.id;
    const versions = await tx.findBy(FormVersion, { formId });
    const responses = await tx.find(FormResponse, {
      relations: { respondent: job.named },
      where: { formId },
    });
    responses.sort((a, b) => bySubmitted(a, b) || byId(a, b));
    const rows = search(versions, responses, job.filter ?? {}, job.named);
    if (!job.named && rows.length < MIN_GROUP) {
      throw exportNotAllowed(
        `익명 폼은 응답이 ${MIN_GROUP}개 이상일 때만 내보낼 수 있습니다`,
      );
    }
    return { versions, rows };
  }

  /** 요청한 본인만, 지금도 권한이 있을 때 */
  private async findExport(user: User, formId: number, exportId: string) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const exports = this.dataSource.getRepository(ResultExport);
    const job = await exports.findOneBy({
      id: exportId,
      formId,
      userId: user.id,
    });
    if (!job) throw new NotFoundException('내보내기를 찾을 수 없습니다');
    // snapshot이 없는 것은 이 열이 생기기 전의 요청이라 다시 요청하게 한다
    if (
      job.expiresAt <= new Date() ||
      !(await exports.existsBy({ id: job.id, snapshot: Not(IsNull()) }))
    ) {
      throw exportExpired();
    }
    return job;
  }

  private async form(tx: EntityManager, formId: number) {
    const form = await tx.findOneBy(Form, { id: formId });
    if (!form) throw formNotFound();
    return form;
  }
}
