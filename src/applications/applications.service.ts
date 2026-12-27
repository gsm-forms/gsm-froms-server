import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, IsNull, MoreThan, Not } from 'typeorm';
import {
  assertApprovable,
  loadSeats,
  lockCapacities,
  seatOf,
} from '../capacity/seats.js';
import { assertNotVote } from '../publishing/publishing.rules.js';
import { FormAccess } from '../forms/form-access.service.js';
import { findForm } from '../forms/form-edit.js';
import { Page } from '../http/page.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { publishedTitles } from '../publishing/published-titles.js';
import { CanceledResponse } from '../responses/canceled-response.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { SlotReservation } from '../slots/slot-reservation.entity.js';
import type { User } from '../users/user.entity.js';
import {
  ApplicationReview,
  type ApplicationStatus,
} from './application-review.entity.js';
import type { ListApplications, Review } from './applications.schema.js';

type Row = FormResponse & { review: ApplicationReview | null };

@Injectable()
export class ApplicationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
    private readonly notifications: NotificationsService,
  ) {}

  async list(user: User, formId: number, query: ListApplications) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const { status, page, size } = query;
    return this.dataSource.transaction(async (tx) => {
      const form = await findForm(tx, formId);
      assertNotVote(form);
      const named = form.anonymity === 'NAMED';
      // shortcut: 두 테이블을 합치고 대기를 계산하려고 전부 읽어 메모리에서 나눈다. 느려지면 SQL UNION으로 옮긴다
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
      const rows = (await qb.getMany()) as Row[];
      const canceled = await tx.find(CanceledResponse, {
        where: { formId, submittedAt: Not(IsNull()) },
        relations: { respondent: named },
      });
      const seats = await loadSeats(tx, formId);
      const waiting = (id: string) =>
        seats.some((c) => seatOf(c, id)?.status === 'WAITING');

      const toItem = (
        { id, respondent, submittedAt }: FormResponse | CanceledResponse,
        status: ApplicationStatus,
      ) => ({
        responseId: id,
        // 익명 폼은 respondent 자체를 담지 않는다
        ...(named && {
          respondent: respondent && {
            name: respondent.name,
            studentNumber: respondent.studentNumber,
          },
        }),
        status,
        submittedAt: submittedAt!,
      });
      const all = [
        ...rows.map((r) =>
          toItem(
            r,
            r.review?.status ??
              (waiting(r.id) ? 'WAITLISTED' : 'PENDING_REVIEW'),
          ),
        ),
        ...canceled.map((r) => toItem(r, 'CANCELED')),
      ]
        .filter((item) => !status || item.status === status)
        // 먼저 신청한 것부터 검토한다
        .sort(
          (a, b) =>
            a.submittedAt.getTime() - b.submittedAt.getTime() ||
            a.responseId.localeCompare(b.responseId),
        );
      return new Page(all.slice((page - 1) * size, page * size), {
        page,
        size,
        totalCount: all.length,
      });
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
    const notice = await this.dataSource.transaction(async (tx) => {
      await lockCapacities(tx, formId); // 승인할 자리를 제출과 차례로 확인한다
      // 응답 행을 잠가 같은 신청의 검토·취소가 차례로 돌게 한다
      const response = await tx.findOne(FormResponse, {
        select: { id: true, respondentId: true },
        where: { id: responseId, formId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!response) {
        if (await tx.existsBy(CanceledResponse, { id: responseId, formId })) {
          throw new ConflictException({
            code: 'ALREADY_CANCELED',
            message: '취소된 신청입니다',
          });
        }
        throw new NotFoundException('응답을 찾을 수 없습니다');
      }
      const current = await tx.findOneBy(ApplicationReview, { responseId });
      if (status === 'APPROVED') {
        const reinstating = current?.status === 'REJECTED';
        await assertApprovable(tx, formId, responseId, reinstating);
      }
      await tx.save(ApplicationReview, {
        responseId,
        status,
        reason: dto.reason || null,
        reviewedById: user.id,
        reviewedAt: new Date(),
      });
      let released = false;
      if (status === 'REJECTED' && response.respondentId) {
        const reservation = { formId, userId: response.respondentId };
        // 이미 시작한 시간대의 예약은 기록으로 남긴다
        released = await tx.existsBy(SlotReservation, {
          ...reservation,
          slot: { startAt: MoreThan(new Date()) },
        });
        if (released) await tx.delete(SlotReservation, reservation);
      }
      // 같은 결정을 되풀이하면 알리지 않는다(반려는 사유까지 같을 때). 비연결 익명 응답은 알릴 계정이 없다
      const repeated =
        current?.status === status &&
        (status === 'APPROVED' || current.reason === dto.reason);
      if (repeated || !response.respondentId) return null;
      const titles = await publishedTitles(tx, [formId]);
      return {
        userId: response.respondentId,
        formTitle: titles.get(formId)!,
        released,
      };
    });
    if (notice) {
      const approved = status === 'APPROVED';
      const result = `'${notice.formTitle}' 신청이 ${approved ? '승인' : '반려'}되었어요.${notice.released ? ' 시간대 예약도 취소되었어요.' : ''}`;
      await this.notifications.notify({
        userId: notice.userId,
        type: `APPLICATION_${status}`,
        title: approved ? '신청이 승인되었어요' : '신청이 반려되었어요',
        body: (approved ? result : `${result}\n사유: ${dto.reason}`).slice(
          0,
          1000,
        ),
        link: `/forms/${formId}/submission`,
        // 결정이 바뀌었다가 돌아오면 다시 알린다
        dedupeKey: `review:${responseId}:${Date.now()}`,
      });
    }
    return { status };
  }
}
