import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager, In, LessThanOrEqual } from 'typeorm';
import { linkedStudentIds } from '../discord/linked-students.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { Page } from '../http/page.js';
import { FormAudience } from '../publishing/form-audience.entity.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { effectiveStatus } from '../publishing/publishing.rules.js';
import { PublishingService } from '../publishing/publishing.service.js';
import { submittedStudentIds } from '../publishing/submitted-students.js';
import { isTargeted } from '../publishing/targeted.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { RosterSync } from '../roster/roster-sync.entity.js';
import { rosterStatus } from '../roster/roster.rules.js';
import type { User } from '../users/user.entity.js';
import { toCsv, toTable, toXlsx } from './export.rules.js';
import { ResultExport } from './result-export.entity.js';
import { matchesSearch, MIN_GROUP, statistics } from './results.rules.js';
import type {
  CreateExport,
  ListResponses,
  NonSubmitters,
  ResultVisibility,
} from './results.schema.js';

const EXPORT_TTL_MS = 24 * 3_600_000;

const notPublic = () =>
  new ForbiddenException({
    code: 'RESULT_NOT_PUBLIC',
    message: '공개된 결과가 아닙니다',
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

const rosterUnverified = () =>
  new ConflictException({
    code: 'ROSTER_UNVERIFIED',
    message: '학생 명단 동기화를 확인 중이에요. 잠시 후 다시 시도해 주세요',
  });

// 익명 폼은 respondent 자체를 담지 않는다
const toRow = (
  { id, version, respondent, submittedAt, answers }: FormResponse,
  named: boolean,
) => ({
  responseId: id,
  version,
  ...(named && {
    respondent: respondent && {
      name: respondent.name,
      studentNumber: respondent.studentNumber,
    },
  }),
  submittedAt,
  answers,
});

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
    const { page, size, columns } = query;
    return this.dataSource.transaction(async (tx) => {
      const named = (await this.form(tx, formId)).anonymity === 'NAMED';
      // shortcut: 답이 JSON이라 전부 읽어 메모리에서 거른다. 1인 1응답이라 전교생 수가 상한이고, 그보다 커지면 SQL로 옮긴다
      const all = await tx.find(FormResponse, {
        relations: { respondent: named },
        where: { formId },
        order: {
          submittedAt: query.sort === 'submittedAt,asc' ? 'ASC' : 'DESC',
          id: 'ASC',
        },
      });
      const versions = await tx.findBy(FormVersion, { formId });
      const found = search(versions, all, query, named);
      const rows = found.slice((page - 1) * size, page * size).map((r) => {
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
      const named = (await this.form(tx, formId)).anonymity === 'NAMED';
      const found = await tx.findOne(FormResponse, {
        relations: { respondent: named },
        where: { id: responseId, formId },
      });
      if (!found) throw new NotFoundException('응답을 찾을 수 없습니다');
      return toRow(found, named);
    });
  }

  async statistics(user: User, formId: number) {
    const role = await this.access.require(formId, user);
    return this.dataSource.transaction(async (tx) =>
      statistics(
        await tx.findBy(FormVersion, { formId }),
        await tx.find(FormResponse, {
          select: { version: true, answers: true },
          where: { formId },
        }),
        role === 'OWNER' || role === 'RESULT_MANAGER',
      ),
    );
  }

  async submissionStatus(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    return this.dataSource.transaction(async (tx) => {
      const form = await this.form(tx, formId);
      const roster = await this.roster(tx);
      if (!roster.syncedAt) throw rosterUnverified();
      const targets = await this.targets(tx, formId);
      // 익명 폼은 대상을 좁혀 가며 누가 냈는지 알아낼 수 있어, 대상과 대조하지 않고 전체 제출 수만 쓴다
      let submittedCount: number;
      if (form.anonymity === 'NAMED') {
        const submitted = new Set(await submittedStudentIds(tx, formId));
        submittedCount = targets.filter((s) => submitted.has(s.id)).length;
      } else {
        submittedCount = Math.min(
          await tx.countBy(FormSubmission, { formId }),
          targets.length,
        );
      }
      const linked = new Set(await linkedStudentIds(tx));
      const discordLinkedCount = targets.filter((s) => linked.has(s.id)).length;
      return {
        targetCount: targets.length,
        submittedCount,
        notSubmittedCount: targets.length - submittedCount,
        discordLinkedCount,
        notLinkedCount: targets.length - discordLinkedCount,
        rosterSyncedAt: roster.syncedAt,
        rosterStatus: roster.status,
      };
    });
  }

  async nonSubmitters(user: User, formId: number, query: NonSubmitters) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const { grade, classNum, page, size } = query;
    return this.dataSource.transaction(async (tx) => {
      // 작성자 익명도 미제출자를 빼면 누가 냈는지 드러나므로 실명 폼만 준다
      if ((await this.form(tx, formId)).anonymity !== 'NAMED') {
        throw new ForbiddenException({
          code: 'ANONYMOUS_FORM',
          message: '익명 폼은 미제출자를 볼 수 없습니다',
        });
      }
      // 개인 명단은 오래된 명단(PARTIAL)으로도 내주지 않는다
      if ((await this.roster(tx)).status !== 'VERIFIED') {
        throw rosterUnverified();
      }
      const submitted = new Set(await submittedStudentIds(tx, formId));
      const linked = new Set(await linkedStudentIds(tx));
      const found = (await this.targets(tx, formId)).filter(
        (s) =>
          !submitted.has(s.id) &&
          (!grade || s.grade === grade) &&
          (!classNum || s.classNum === classNum),
      );
      const rows = found
        .slice((page - 1) * size, page * size)
        .map(({ id, name, studentNumber }) => ({
          studentId: id,
          name,
          studentNumber,
          discordLinked: linked.has(id),
          lastDmStatus: null, // shortcut: DM 발송(#18) 뒤에 채운다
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
      const form = await tx.findOneBy(Form, { id: formId });
      const now = new Date();
      if (
        !form ||
        form.resultVisibility === 'PRIVATE' ||
        !['CLOSED', 'ARCHIVED'].includes(effectiveStatus(form, now)) ||
        (form.resultPublishAt && form.resultPublishAt > now)
      ) {
        throw notPublic();
      }
      if (
        form.resultVisibility === 'AFTER_CLOSE' &&
        !(user && (await isTargeted(tx, user, formId)))
      ) {
        throw notPublic();
      }
      // 신고로 정지한 폼은 마감돼 있어도 기각 전까지 공개하지 않는다
      if (await tx.existsBy(FormReport, { formId, status: 'SUSPENDED' })) {
        throw notPublic();
      }
      const versions = await tx.find(FormVersion, {
        where: { formId },
        order: { version: 'DESC' },
      });
      // 게시한 적 없는 폼은 내용을 보여주지 않는다
      if (!versions.length) throw notPublic();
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
      const { versions } = await this.exportRows(tx, form, job);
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
      await tx.insert(ResultExport, job);
      this.logger.log(
        `내보내기 요청 export=${job.id} form=${formId} user=${user.id}`,
      );
      return { exportId: job.id, status: 'PENDING' };
    });
  }

  async exportStatus(user: User, formId: number, exportId: string) {
    const { expiresAt } = await this.findExport(user, formId, exportId);
    // 파일은 내려받을 때 만들어 항상 준비돼 있다
    return { status: 'READY', expiresAt };
  }

  async exportFile(user: User, formId: number, exportId: string) {
    const job = await this.findExport(user, formId, exportId);
    const { versions, rows } = await this.dataSource.transaction(async (tx) =>
      this.exportRows(tx, await this.form(tx, formId), job),
    );
    const table = toTable(versions, rows, job.named, job.columns);
    const body = job.format === 'CSV' ? toCsv(table) : await toXlsx(table);
    // 파일을 다 만든 뒤, 내주기 전에 기록한다
    await this.dataSource
      .getRepository(ResultExport)
      .update(job.id, { downloadedAt: new Date() });
    this.logger.log(
      `내보내기 다운로드 export=${job.id} form=${formId} user=${user.id}`,
    );
    return {
      filename: `form-${formId}-responses.${job.format.toLowerCase()}`,
      body,
    };
  }

  /**
   * 요청한 시각까지의 게시 버전과 응답. 요청할 때와 내려받을 때 같은 규칙으로 막는다.
   * shortcut: 파일을 저장하지 않고 다시 만든다. 응답 수정·취소(RESP-03)가 생기면 요청 때 저장한다
   */
  private async exportRows(tx: EntityManager, form: Form, job: ResultExport) {
    if (form.anonymity === 'UNLINKED') {
      throw exportNotAllowed('익명 비연결 폼은 내보낼 수 없습니다');
    }
    if (job.named !== (form.anonymity === 'NAMED')) {
      throw exportNotAllowed('익명 설정이 바뀌었습니다. 다시 요청해 주세요');
    }
    const formId = form.id;
    const versions = await tx.findBy(FormVersion, {
      formId,
      publishedAt: LessThanOrEqual(job.createdAt),
    });
    const responses = await tx.find(FormResponse, {
      relations: { respondent: job.named },
      where: { formId, submittedAt: LessThanOrEqual(job.createdAt) },
      order: { submittedAt: 'ASC', id: 'ASC' },
    });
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
    const job = await this.dataSource
      .getRepository(ResultExport)
      .findOneBy({ id: exportId, formId, userId: user.id });
    if (!job) throw new NotFoundException('내보내기를 찾을 수 없습니다');
    if (job.expiresAt <= new Date()) {
      throw new GoneException({
        code: 'EXPORT_EXPIRED',
        message: '파일의 다운로드 기간이 만료됐어요',
      });
    }
    return job;
  }

  private async form(tx: EntityManager, formId: number) {
    const form = await tx.findOneBy(Form, { id: formId });
    if (!form) throw formNotFound();
    return form;
  }

  private async roster(tx: EntityManager) {
    const latest = await tx.findOne(RosterSync, {
      where: {},
      order: { id: 'DESC' },
    });
    const lastOk = await tx.findOne(RosterSync, {
      where: { state: 'SUCCEEDED' },
      order: { id: 'DESC' },
    });
    return {
      status: rosterStatus(latest?.state, !!lastOk),
      syncedAt: lastOk?.finishedAt ?? null,
    };
  }

  /** 지금 응답 대상인 재학생. 응답 자격 확인처럼 ALL은 설정 뒤에 들어온 학생도 넣는다 */
  private async targets(tx: EntityManager, formId: number) {
    const audience = await tx.findOneBy(FormAudience, { formId });
    return tx.find(RosterStudent, {
      where: {
        active: true,
        ...(audience &&
          audience.type !== 'ALL' && { id: In(audience.studentIds) }),
      },
      order: { studentNumber: 'ASC', id: 'ASC' },
    });
  }
}
