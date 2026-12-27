import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ApplicationReview } from '../applications/application-review.entity.js';
import { FormAccess } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { Form } from '../forms/form.entity.js';
import { Question } from '../questions/question.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import type { User } from '../users/user.entity.js';
import type { SetCapacity } from './capacity.schema.js';
import { OptionCapacity } from './option-capacity.entity.js';
import {
  limitableQuestion,
  loadSeats,
  pickers,
  loadResponses,
  seatOf,
} from './seats.js';
import { lockForm } from '../forms/form-edit.js';
import { openForm } from '../publishing/open-form.js';

const toView = (
  {
    optionId,
    capacity,
    waitlist,
  }: Pick<OptionCapacity, 'optionId' | 'capacity' | 'waitlist'>,
  count: number,
) => ({
  optionId,
  capacity,
  waitlist,
  taken: Math.min(count, capacity),
  waiting: Math.max(count - capacity, 0),
});

@Injectable()
export class CapacityService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  /** 폼 멤버, 이미 낸 학생(마감 뒤에도 자기 순번을 본다), 지금 응답할 수 있는 학생 */
  list(user: User, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      const mine = await tx.findOne(FormResponse, {
        select: { id: true },
        where: { formId, respondentId: user.id },
      });
      if (!mine) {
        if (await tx.existsBy(FormMember, { formId, userId: user.id })) {
          // 졸업·탈퇴한 공동작업자는 막는다
          await this.access.requireIn(tx, formId, user);
        } else {
          const form = await tx.findOneBy(Form, { id: formId });
          await openForm(tx, user, form);
        }
      }
      return (await loadSeats(tx, formId)).map((c) => ({
        ...toView(c, c.responseIds.length),
        mine: seatOf(c, mine?.id),
      }));
    });
  }

  async set(user: User, formId: number, optionId: string, dto: SetCapacity) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    return this.dataSource.transaction(async (tx) => {
      // 폼을 잠가 진행 중인 제출(공유 잠금)이 끝난 뒤에 센다
      const form = await lockForm(tx, formId);
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      // 선택지별 정확한 인원이 드러나므로 실명 폼에만 둔다
      if (form.anonymity !== 'NAMED') {
        throw new ForbiddenException({
          code: 'ANONYMOUS_FORM',
          message: '익명 폼에는 정원을 둘 수 없습니다',
        });
      }
      // 정원이 차는 순간 마지막에 투표한 사람의 선택이 드러난다
      if (form.voteMode) {
        throw new ForbiddenException({
          code: 'VOTE_FORM',
          message: '투표 폼에는 정원을 둘 수 없습니다',
        });
      }
      const question = limitableQuestion(
        await tx.findBy(Question, { formId }),
        optionId,
      );
      if (!question) {
        throw new NotFoundException('정원을 둘 수 있는 선택지가 없습니다');
      }
      const row = { formId, optionId, questionId: question.id, ...dto };
      const before = await tx.findOneBy(OptionCapacity, { formId, optionId });
      const count = pickers(await loadResponses(tx, formId), row).length;
      // 이미 확정된 사람이 대기로 밀리면 안 된다. 처음 설정할 때는 고른 사람 모두가 확정 상태다
      if (dto.capacity < Math.min(count, before?.capacity ?? count)) {
        throw new ConflictException({
          code: 'CAPACITY_BELOW_TAKEN',
          message: '이미 확정된 인원보다 적게 줄일 수 없습니다',
        });
      }
      await tx.save(OptionCapacity, row);
      return toView(row, count);
    });
  }

  /** 승격은 제출 순서로 저절로 일어난다. 여기서는 이 응답이 확정됐는지 확인해 준다 */
  async checkPromotion(user: User, formId: number, responseId: string) {
    await this.access.require(formId, user, 'OWNER');
    return this.dataSource.transaction(async (tx) => {
      if (!(await tx.existsBy(FormResponse, { id: responseId, formId }))) {
        throw new NotFoundException('응답을 찾을 수 없습니다');
      }
      const rejected = { responseId, status: 'REJECTED' as const };
      if (await tx.existsBy(ApplicationReview, rejected)) {
        return { status: 'REJECTED' };
      }
      const seats = await loadSeats(tx, formId);
      if (seats.some((c) => seatOf(c, responseId)?.status === 'WAITING')) {
        throw new ConflictException({
          code: 'NO_CAPACITY',
          message: '아직 빈 자리가 없습니다',
        });
      }
      return { status: 'CONFIRMED' };
    });
  }
}
