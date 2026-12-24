import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { assertReinstatable, lockCapacities } from '../capacity/seats.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { Page } from '../http/page.js';
import { FormResponse } from '../responses/form-response.entity.js';
import type { User } from '../users/user.entity.js';
import { ApplicationReview } from './application-review.entity.js';
import type { ListApplications, Review } from './applications.schema.js';

type Row = FormResponse & { review: ApplicationReview | null };

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  async list(user: User, formId: number, query: ListApplications) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const { status, page, size } = query;
    return this.dataSource.transaction(async (tx) => {
      const form = await tx.findOneBy(Form, { id: formId });
      if (!form) throw formNotFound();
      const named = form.anonymity === 'NAMED';
      const qb = tx
        .createQueryBuilder(FormResponse, 'r')
        .select(['r.id', 'r.submittedAt']) // 답(JSON)은 읽지 않는다
        .leftJoinAndMapOne(
          'r.review',
          ApplicationReview,
          'a',
          'a.responseId = r.id',
        )
        .where('r.formId = :formId', { formId });
      if (named) qb.leftJoinAndSelect('r.respondent', 'u');
      if (status === 'PENDING_REVIEW') qb.andWhere('a.responseId IS NULL');
      else if (status) qb.andWhere('a.status = :status', { status });
      const [rows, totalCount] = await qb
        .orderBy('r.submittedAt', 'ASC') // 먼저 신청한 것부터 검토한다
        .addOrderBy('r.id', 'ASC')
        .offset((page - 1) * size) // 응답당 한 행씩만 조인된다
        .limit(size)
        .getManyAndCount();
      const items = (rows as Row[]).map(
        ({ id, respondent, review, submittedAt }) => ({
          responseId: id,
          // 익명 폼은 respondent 자체를 담지 않는다
          ...(named && {
            respondent: respondent && {
              name: respondent.name,
              studentNumber: respondent.studentNumber,
            },
          }),
          status: review?.status ?? 'PENDING_REVIEW',
          submittedAt,
        }),
      );
      return new Page(items, { page, size, totalCount });
    });
  }

  /** 승인·반려. 다시 검토하면 마지막 결정으로 덮어쓴다 */
  async review(user: User, formId: number, responseId: string, dto: Review) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    if (dto.decision === 'REJECT' && !dto.reason) {
      throw new BadRequestException({
        code: 'REASON_REQUIRED',
        message: '반려 사유를 입력해 주세요',
      });
    }
    const status = dto.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    return this.dataSource.transaction(async (tx) => {
      await lockCapacities(tx, formId); // 다시 승인할 때 제출과 차례로 돈다
      // 응답 행을 잠가 같은 신청의 검토·취소가 차례로 돌게 한다
      const response = await tx.findOne(FormResponse, {
        select: { id: true },
        where: { id: responseId, formId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!response) throw new NotFoundException('응답을 찾을 수 없습니다');
      const current = await tx.findOneBy(ApplicationReview, { responseId });
      if (current?.status === 'CANCELED') {
        throw new ConflictException({
          code: 'ALREADY_CANCELED',
          message: '취소된 신청입니다',
        });
      }
      if (current?.status === 'REJECTED' && status === 'APPROVED') {
        await assertReinstatable(tx, formId, responseId);
      }
      await tx.save(ApplicationReview, {
        responseId,
        status,
        reason: dto.reason || null,
        reviewedById: user.id,
        reviewedAt: new Date(),
      });
      return { status };
    });
  }
}
