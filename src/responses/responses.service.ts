import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import {
  assertSeats,
  loadSeats,
  lockCapacities,
  seatOf,
} from '../capacity/seats.js';
import { formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import { FormAudience } from '../publishing/form-audience.entity.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { effectiveStatus } from '../publishing/publishing.rules.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { ineligibleReason } from '../users/profile.js';
import type { User } from '../users/user.entity.js';
import { FormResponse } from './form-response.entity.js';
import { FormSubmission } from './form-submission.entity.js';
import { checkAnswers } from './responses.rules.js';
import type { Submit } from './responses.schema.js';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

const alreadySubmitted = () =>
  new ConflictException({
    code: 'ALREADY_SUBMITTED',
    message: '이미 제출한 폼입니다',
  });

const toReceipt = ({ id, submittedAt }: FormResponse) => ({
  responseId: id,
  submittedAt,
  receipt: id.slice(0, 12).toUpperCase(),
});

@Injectable()
export class ResponsesService {
  constructor(private readonly dataSource: DataSource) {}

  respondForm(user: User, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      const form = await tx.findOneBy(Form, { id: formId });
      const { content, version } = await this.open(tx, user, form);
      const submitted = await tx.existsBy(FormSubmission, {
        formId,
        userId: user.id,
      });
      // 익명 비연결 응답은 respondentId가 없어 myResponseId도 없다
      const mine = await tx.findOne(FormResponse, {
        select: { id: true },
        where: { formId, respondentId: user.id },
      });
      return {
        formId,
        version,
        ...content,
        respondent: { name: user.name, studentNumber: user.studentNumber },
        anonymity: form!.anonymity,
        submitted,
        myResponseId: mine?.id,
        closeAt: form!.closeAt,
      };
    });
  }

  /** 제출하고, 정원이 있는 선택지를 골랐으면 확정·대기 상태를 붙여 돌려준다 */
  async submit(user: User, formId: number, key: string, dto: Submit) {
    const receipt = await this.save(user, formId, key, dto);
    const seats = await loadSeats(this.dataSource.manager, formId);
    return {
      ...receipt,
      seats: seats.flatMap((c) => {
        const seat = seatOf(c, receipt.responseId);
        return seat ? [{ optionId: c.optionId, ...seat }] : [];
      }),
    };
  }

  private async save(user: User, formId: number, key: string, dto: Submit) {
    const id = sha256(`${formId}:${user.id}:${key.toLowerCase()}`);
    const requestHash = sha256(JSON.stringify(dto));
    // 같은 키의 재시도는 그 사이 마감됐어도 처음 결과를 돌려준다
    const replay = async () => {
      const found = await this.dataSource
        .getRepository(FormResponse)
        .findOneBy({ id });
      if (found && found.requestHash !== requestHash) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_REUSED',
          message: '같은 Idempotency-Key로 다른 내용을 보냈습니다',
        });
      }
      return found && toReceipt(found);
    };
    const before = await replay();
    if (before) return before;
    const created = await this.dataSource
      .transaction(async (tx) => {
        // 공유 잠금: 제출끼리는 함께 돌고, 상태·설정·대상 변경과 폼 삭제만 기다린다
        const form = await tx.findOne(Form, {
          where: { id: formId },
          lock: { mode: 'pessimistic_read' },
        });
        await lockCapacities(tx, formId);
        const { content, version } = await this.open(tx, user, form);
        // 낸 사람에게는 버전·답 오류보다 먼저 알린다
        if (await tx.existsBy(FormSubmission, { formId, userId: user.id })) {
          return null;
        }
        if (dto.version !== version) {
          throw new ConflictException({
            code: 'VERSION_CONFLICT',
            message: '폼이 바뀌었습니다. 새로 불러온 뒤 다시 제출해 주세요',
          });
        }
        const answers = checkAnswers(content, dto.answers);
        await assertSeats(tx, formId, answers);
        await tx.insert(FormSubmission, { formId, userId: user.id });
        const response = tx.create(FormResponse, {
          id,
          formId,
          version,
          respondentId: form!.anonymity === 'UNLINKED' ? null : user.id,
          answers,
          requestHash,
          submittedAt: new Date(),
        });
        await tx.insert(FormResponse, response);
        return toReceipt(response);
      })
      .catch((error: unknown) => {
        const code = (error as { driverError?: { code?: string } }).driverError
          ?.code;
        if (code !== 'ER_DUP_ENTRY') throw error;
        return null;
      });
    if (created) return created;
    // 같은 키의 동시 요청이 먼저 끝났으면 그 결과, 아니면 이미 제출한 사람
    const winner = await replay();
    if (winner) return winner;
    throw alreadySubmitted();
  }

  /** 지금 이 사용자가 응답할 수 있는 폼인지 확인하고 최신 게시 버전을 돌려준다 */
  async open(tx: EntityManager, user: User, form: Form | null) {
    if (!form) throw formNotFound();
    const latest = await tx.findOne(FormVersion, {
      where: { formId: form.id },
      order: { version: 'DESC' },
    });
    const status = effectiveStatus(form, new Date());
    // 게시한 적 없는 폼은 있는지도 알려주지 않는다
    if (!latest || status === 'DRAFT') throw formNotFound();
    if (status === 'CLOSED' || status === 'ARCHIVED') {
      throw new HttpException(
        { code: 'FORM_CLOSED', message: '마감된 폼입니다' },
        HttpStatus.GONE,
      );
    }
    if (status !== 'PUBLISHED') {
      throw new HttpException(
        { code: 'FORM_NOT_OPEN', message: '아직 응답을 받지 않는 폼입니다' },
        423,
      );
    }
    if (ineligibleReason(user) || !(await this.targeted(tx, user, form.id))) {
      throw new ForbiddenException({
        code: 'NOT_ELIGIBLE',
        message: '이 폼의 응답 대상이 아닙니다',
      });
    }
    return latest;
  }

  private async targeted(tx: EntityManager, user: User, formId: number) {
    const audience = await tx.findOneBy(FormAudience, { formId });
    // 전교생 대상은 명단 저장 뒤에 들어온 학생도 받는다
    if (!audience || audience.type === 'ALL') return true;
    // shortcut: 계정과 명단을 잇는 id가 없어 학번+이름으로 찾는다. DataGSM 학생 id를 저장하면 그것으로 바꾼다
    const student = await tx.findOneBy(RosterStudent, {
      active: true,
      studentNumber: user.studentNumber!,
      name: user.name!,
    });
    return !!student && audience.studentIds.includes(student.id);
  }
}
