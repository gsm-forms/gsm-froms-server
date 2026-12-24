import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, LessThan, MoreThan } from 'typeorm';
import { FormAccess, formNotFound } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { Form } from '../forms/form.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { ResponsesService } from '../responses/responses.service.js';
import type { User } from '../users/user.entity.js';
import { FormSlot } from './form-slot.entity.js';
import type { CreateSlot } from './slots.schema.js';

@Injectable()
export class SlotsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
    private readonly responses: ResponsesService,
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
        await this.responses.open(tx, user, form);
      }
      const slots = await tx.find(FormSlot, {
        where: { formId },
        order: { startAt: 'ASC' },
      });
      return slots.map(({ id, startAt, endAt, capacity }) => ({
        slotId: id,
        startAt,
        endAt,
        capacity,
        // shortcut: 명세에 슬롯 예약 API가 없어 잔여는 정원 그대로다. 예약이 생기면 예약 수를 뺀다
        remaining: capacity,
      }));
    });
  }

  async create(user: User, formId: number, dto: CreateSlot) {
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    return this.dataSource.transaction(async (tx) => {
      // 폼을 잠가 동시에 만든 겹치는 슬롯이 둘 다 저장되지 않게 한다
      const form = await tx.findOne(Form, {
        where: { id: formId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!form) throw formNotFound();
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      // 끝 시각과 다음 시작 시각이 같은 것은 겹침이 아니다
      const overlaps = await tx.existsBy(FormSlot, {
        formId,
        startAt: LessThan(dto.endAt),
        endAt: MoreThan(dto.startAt),
      });
      if (overlaps) {
        throw new ConflictException({
          code: 'SLOT_OVERLAP',
          message: '다른 슬롯과 시간이 겹칩니다',
        });
      }
      const { id } = await tx.save(FormSlot, { formId, ...dto });
      return { slotId: id };
    });
  }
}
