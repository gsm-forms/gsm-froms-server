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
  Not,
} from 'typeorm';
import { StoredFile } from '../files/file.entity.js';
import { FormAccess } from '../forms/form-access.service.js';
import { findForm } from '../forms/form-edit.js';
import type { Form } from '../forms/form.entity.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import type { User } from '../users/user.entity.js';
import { toCsv, toTable, toXlsx } from './export.rules.js';
import { ResultExport } from './result-export.entity.js';
import { byId, bySubmitted, MIN_GROUP, search } from './results.rules.js';
import type { CreateExport } from './results.schema.js';

const EXPORT_TTL_MS = 24 * 3_600_000;

const exportExpired = () =>
  new GoneException({
    code: 'EXPORT_EXPIRED',
    message: '파일의 다운로드 기간이 만료됐어요',
  });

const exportNotAllowed = (message: string) =>
  new ForbiddenException({ code: 'EXPORT_NOT_ALLOWED', message });

/** 응답 표 내보내기(CSV·XLSX) */
@Injectable()
export class ExportsService {
  private readonly logger = new Logger(ExportsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  async create(user: User, formId: number, dto: CreateExport) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    return this.dataSource.transaction(async (tx) => {
      const form = await findForm(tx, formId);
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
      const files = job.named
        ? await tx.find(StoredFile, {
            select: { id: true, name: true },
            where: { formId },
          })
        : [];
      job.snapshot = toTable(versions, rows, job.named, job.columns, files);
      await tx.insert(ResultExport, job);
      this.logger.log(
        `내보내기 요청 export=${job.id} form=${formId} user=${user.id}`,
      );
      return { exportId: job.id, status: 'PENDING' };
    });
  }

  async status(user: User, formId: number, exportId: string) {
    const { expiresAt } = await this.find(user, formId, exportId);
    // 표는 요청할 때 저장해 항상 준비돼 있다
    return { status: 'READY', expiresAt };
  }

  async file(user: User, formId: number, exportId: string) {
    const job = await this.find(user, formId, exportId);
    this.assertExportable(await findForm(this.dataSource.manager, formId), job);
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
  private async find(user: User, formId: number, exportId: string) {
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
}
