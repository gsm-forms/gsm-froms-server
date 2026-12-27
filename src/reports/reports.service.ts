import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, In } from 'typeorm';
import type { Env } from '../config/env.schema.js';
import { formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { Page } from '../http/page.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { publishedTitles } from '../publishing/published-titles.js';
import { requireOperator, requireStudent } from '../users/require-role.js';
import type { User } from '../users/user.entity.js';
import { FormReport } from './form-report.entity.js';
import { canHandle } from './reports.rules.js';
import type {
  CreateReport,
  HandleReport,
  ListReports,
} from './reports.schema.js';

const reportNotFound = () => new NotFoundException('신고를 찾을 수 없습니다');

@Injectable()
export class ReportsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** 게시한 적 있는 폼만 신고할 수 있다. 처리 전인 내 신고가 있으면 새로 쌓지 않고 내용을 바꾼다 */
  async create(user: User, formId: number, dto: CreateReport) {
    requireStudent(user);
    return this.dataSource.transaction(async (tx) => {
      // 폼 삭제·신고 처리와 같은 잠금이라 접수한 신고가 사라지거나 처리된 신고가 바뀌지 않는다
      await tx.findOne(Form, {
        where: { id: formId },
        lock: { mode: 'pessimistic_write' },
      });
      // 초안은 있는지도 알려주지 않는다
      if (!(await tx.existsBy(FormVersion, { formId }))) throw formNotFound();
      const pending = await tx.findOneBy(FormReport, {
        formId,
        reporterId: user.id,
        status: 'PENDING',
      });
      const { id } = await tx.save(FormReport, {
        id: pending?.id,
        formId,
        reporterId: user.id,
        reason: dto.reason,
        detail: dto.detail || null,
      });
      return { reportId: id };
    });
  }

  /** 운영자는 폼 멤버가 아니라서 판단에 필요한 제목·내용을 함께 준다. 신고자는 알려주지 않는다 */
  async list(user: User, { status, page, size }: ListReports) {
    this.requireOperator(user);
    const [rows, totalCount] = await this.dataSource
      .getRepository(FormReport)
      .findAndCount({
        where: status && { status }, // TypeORM은 undefined 조건에 예외를 던진다
        order: { id: 'DESC' },
        skip: (page - 1) * size,
        take: size,
      });
    // form.title은 편집 중인 제목이라 게시한 제목을 따로 읽는다
    const titles = await publishedTitles(
      this.dataSource.manager,
      rows.map((r) => r.formId),
    );
    return new Page(
      rows.map((r) => ({
        reportId: r.id,
        formId: r.formId,
        formTitle: titles.get(r.formId)!,
        reason: r.reason,
        detail: r.detail,
        status: r.status,
        note: r.note,
        createdAt: r.createdAt,
      })),
      { page, size, totalCount },
    );
  }

  /**
   * SUSPEND_FORM은 대기 중인 신고에만, DISMISS는 정지한 신고에도 할 수 있다(정지 해제).
   * 해제해도 폼은 PAUSED로 남고 소유자가 직접 재개한다
   */
  async handle(user: User, reportId: number, { action, note }: HandleReport) {
    this.requireOperator(user);
    const found = await this.dataSource
      .getRepository(FormReport)
      .findOneBy({ id: reportId });
    if (!found) throw reportNotFound();
    return this.dataSource.transaction(async (tx) => {
      // 게시 상태 변경(PublishingService)과 같은 잠금이라 정지와 재개가 엇갈리지 않는다
      await tx.findOne(Form, {
        where: { id: found.formId },
        lock: { mode: 'pessimistic_write' },
      });
      const report = await tx.findOneBy(FormReport, { id: reportId });
      if (!report) throw reportNotFound();
      if (!canHandle(report.status, action)) {
        throw new ConflictException({
          code: 'ALREADY_HANDLED',
          message: '이미 처리한 신고입니다',
        });
      }
      const handled = {
        status: action === 'DISMISS' ? 'DISMISSED' : 'SUSPENDED',
        note: note || null,
        handledAt: new Date(),
      } as const;
      await tx.update(FormReport, reportId, {
        ...handled,
        handledById: user.id,
      });
      if (action === 'SUSPEND_FORM') {
        await tx.update(
          Form,
          { id: report.formId, status: In(['SCHEDULED', 'PUBLISHED']) },
          {
            status: 'PAUSED',
            updatedById: null,
            revision: () => 'revision + 1',
          },
        );
      }
      return { reportId, formId: report.formId, ...handled };
    });
  }

  private requireOperator(user: User) {
    requireOperator(user, this.config.get('OPERATOR_EMAILS', { infer: true }));
  }
}
