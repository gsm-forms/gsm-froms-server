import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  DataSource,
  type EntityManager,
  LessThan,
  MoreThan,
  Not,
} from 'typeorm';
import { ApplicationReview } from '../applications/application-review.entity.js';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { Form } from '../forms/form.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import type { User } from '../users/user.entity.js';
import {
  assertNotStarted,
  changeableReservation,
} from './changeable-reservation.js';
import { FormSlot } from './form-slot.entity.js';
import { SlotReservation } from './slot-reservation.entity.js';
import type { SaveSlot } from './slots.schema.js';
import { lockForm } from '../forms/form-edit.js';
import { openForm } from '../publishing/open-form.js';
import {
  effectiveStatus,
  formClosed,
  isClosed,
} from '../publishing/publishing.rules.js';
import { lockForSubmission } from '../responses/submission-lock.js';

const toView = (
  { id, startAt, endAt, capacity }: Omit<FormSlot, 'formId' | 'form'>,
  taken: number,
) => ({
  slotId: id,
  startAt,
  endAt,
  capacity,
  remaining: capacity - taken,
});

const slotNotFound = () => new NotFoundException('시간대를 찾을 수 없습니다');

const slotReserved = () =>
  new ConflictException({
    code: 'SLOT_RESERVED',
    message: '예약이 있는 시간대는 시간을 바꾸거나 삭제할 수 없습니다',
  });

@Injectable()
export class SlotsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  /** 폼 멤버, 이미 낸 학생, 지금 응답할 수 있는 학생 */
  list(user: User, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      const mine = { formId, userId: user.id };
      if (await tx.existsBy(FormMember, mine)) {
        // 졸업·탈퇴한 공동작업자는 막는다
        await this.access.requireIn(tx, formId, user);
      } else if (!(await tx.existsBy(FormSubmission, mine))) {
        // 익명 비연결 폼은 응답에 낸 사람이 없어 제출 기록으로 확인한다
        const form = await tx.findOneBy(Form, { id: formId });
        await openForm(tx, user, form);
      }
      const slots = await tx.find(FormSlot, {
        where: { formId },
        order: { startAt: 'ASC' },
      });
      const reservations = await tx.findBy(SlotReservation, { formId });
      return slots.map((slot) => {
        const taken = reservations.filter((r) => r.slotId === slot.id);
        return {
          ...toView(slot, taken.length),
          mine: taken.some((r) => r.userId === user.id),
        };
      });
    });
  }

  create(user: User, formId: number, dto: SaveSlot) {
    return this.editing(user, formId, async (tx) => {
      await this.assertNoOverlap(tx, formId, dto);
      const { id } = await tx.save(FormSlot, { formId, ...dto });
      return { slotId: id };
    });
  }

  update(user: User, formId: number, slotId: number, dto: SaveSlot) {
    return this.editing(user, formId, async (tx) => {
      const slot = await tx.findOneBy(FormSlot, { id: slotId, formId });
      if (!slot) throw slotNotFound();
      const taken = await tx.countBy(SlotReservation, { slotId });
      const moved =
        slot.startAt.getTime() !== dto.startAt.getTime() ||
        slot.endAt.getTime() !== dto.endAt.getTime();
      if (moved && taken) throw slotReserved();
      if (dto.capacity < taken) {
        throw new ConflictException({
          code: 'CAPACITY_BELOW_TAKEN',
          message: '이미 예약한 인원보다 적게 줄일 수 없습니다',
        });
      }
      await this.assertNoOverlap(tx, formId, dto, slotId);
      await tx.update(FormSlot, slotId, dto);
      return toView({ id: slotId, ...dto }, taken);
    });
  }

  remove(user: User, formId: number, slotId: number) {
    return this.editing(user, formId, async (tx) => {
      if (!(await tx.existsBy(FormSlot, { id: slotId, formId }))) {
        throw slotNotFound();
      }
      if (await tx.existsBy(SlotReservation, { slotId })) throw slotReserved();
      await tx.delete(FormSlot, slotId);
    });
  }

  async reservations(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER', 'RESULT_MANAGER');
    const rows = await this.dataSource.getRepository(SlotReservation).find({
      where: { formId },
      relations: { slot: true, submission: { user: true } },
      order: {
        slot: { startAt: 'ASC' },
        submission: { user: { studentNumber: 'ASC' } },
        userId: 'ASC',
      },
    });
    return rows.map(({ slotId, slot, submission: { user: u } }) => ({
      slotId,
      startAt: slot.startAt,
      endAt: slot.endAt,
      respondent: { name: u.name, studentNumber: u.studentNumber },
    }));
  }

  /** 예약하거나 다른 시간대로 바꾼다. 바꿀 곳이 다 찼으면 기존 예약은 그대로다 */
  reserve(user: User, formId: number, slotId: number) {
    return this.dataSource.transaction(async (tx) => {
      const form = await lockForSubmission(tx, user, formId);
      // 같은 슬롯의 예약을 한 줄로 세운다. 첫 일반 SELECT보다 먼저 잠가야 앞사람의 예약이 보인다 (REPEATABLE READ)
      const slot = await tx.findOne(FormSlot, {
        where: { id: slotId, formId },
        lock: { mode: 'pessimistic_write' },
      });
      await openForm(tx, user, form);
      // 누가 냈는지 드러나므로 실명 폼에서만 예약한다
      if (form!.anonymity !== 'NAMED') {
        throw new ForbiddenException({
          code: 'ANONYMOUS_FORM',
          message: '익명 폼에서는 예약할 수 없습니다',
        });
      }
      if (!slot) throw slotNotFound();
      const key = { formId, userId: user.id };
      if (!(await tx.existsBy(FormSubmission, key))) {
        throw new ConflictException({
          code: 'NOT_SUBMITTED',
          message: '응답을 제출한 뒤에 예약할 수 있습니다',
        });
      }
      await this.assertNotRejected(tx, formId, user.id);
      const mine = await changeableReservation(tx, formId, user.id);
      assertNotStarted(slot);
      const { startAt, endAt } = slot;
      if (mine?.slotId !== slotId) {
        if ((await tx.countBy(SlotReservation, { slotId })) >= slot.capacity) {
          throw new ConflictException({
            code: 'NO_CAPACITY',
            message: `예약 가능한 자리가 없어요.${mine ? ' 기존 예약은 유지됩니다.' : ''}`,
          });
        }
        await tx.save(SlotReservation, { ...key, slotId });
      }
      return { slotId, startAt, endAt };
    });
  }

  cancelReservation(user: User, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      const form = await lockForSubmission(tx, user, formId);
      if (!form) throw formNotFound();
      if (isClosed(effectiveStatus(form, new Date()))) throw formClosed();
      if (!(await changeableReservation(tx, formId, user.id))) {
        throw new NotFoundException('예약이 없습니다');
      }
      await tx.delete(SlotReservation, { formId, userId: user.id });
    });
  }

  /** 검토와 같은 응답 행을 잠근 뒤에 읽어, 반려하는 사이에 예약이 남지 않게 한다 */
  private async assertNotRejected(
    tx: EntityManager,
    formId: number,
    userId: number,
  ) {
    const response = await tx.findOne(FormResponse, {
      select: { id: true },
      where: { formId, respondentId: userId },
    });
    if (!response) return; // 투표는 응답자를 남기지 않고 검토도 받지 않는다
    await tx.findOne(FormResponse, {
      select: { id: true },
      where: { id: response.id },
      lock: { mode: 'pessimistic_write' },
    });
    const review = await tx.findOne(ApplicationReview, {
      where: { responseId: response.id },
      lock: { mode: 'pessimistic_read' },
    });
    if (review?.status === 'REJECTED') {
      throw new ConflictException({
        code: 'APPLICATION_REJECTED',
        message: '반려된 신청은 시간대를 예약할 수 없습니다',
      });
    }
  }

  /** 폼을 잠가 겹치는 슬롯의 동시 저장을 막고, 진행 중인 예약(공유 잠금)이 끝난 뒤에 센다 */
  private async editing<T>(
    user: User,
    formId: number,
    work: (tx: EntityManager) => Promise<T>,
  ) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    return this.dataSource.transaction(async (tx) => {
      await lockForm(tx, formId);
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      return work(tx);
    });
  }

  private async assertNoOverlap(
    tx: EntityManager,
    formId: number,
    { startAt, endAt }: SaveSlot,
    self?: number,
  ) {
    // 끝 시각과 다음 시작 시각이 같은 것은 겹침이 아니다
    const overlaps = await tx.existsBy(FormSlot, {
      formId,
      startAt: LessThan(endAt),
      endAt: MoreThan(startAt),
      ...(self && { id: Not(self) }),
    });
    if (overlaps) {
      throw new ConflictException({
        code: 'SLOT_OVERLAP',
        message: '다른 슬롯과 시간이 겹칩니다',
      });
    }
  }
}
