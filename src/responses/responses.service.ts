import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { createHash, randomInt } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  DataSource,
  type EntityManager,
  LessThanOrEqual,
  MoreThan,
} from 'typeorm';
import {
  assertSeats,
  loadSeats,
  lockCapacities,
  seatOf,
} from '../capacity/seats.js';
import { ApplicationReview } from '../applications/application-review.entity.js';
import { decrypt, encrypt } from '../auth/token-cipher.js';
import type { Env } from '../config/env.schema.js';
import { attachFiles } from '../files/attach-files.js';
import { formNotFound } from '../forms/form-access.service.js';
import { Form } from '../forms/form.entity.js';
import {
  FormVersion,
  type VersionContent,
} from '../publishing/form-version.entity.js';
import {
  effectiveStatus,
  formClosed,
  isClosed,
} from '../publishing/publishing.rules.js';
import { isTargeted } from '../publishing/targeted.js';
import { Page } from '../http/page.js';
import { User } from '../users/user.entity.js';
import { CanceledResponse } from './canceled-response.entity.js';
import { FormDraft } from './form-draft.entity.js';
import { type Answer, FormResponse } from './form-response.entity.js';
import { FormSubmission } from './form-submission.entity.js';
import {
  assertEditable,
  checkAnswers,
  editNotAllowed,
  pushHistory,
} from './responses.rules.js';
import type {
  Edit,
  MyResponses,
  SaveDraft,
  Submit,
} from './responses.schema.js';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export const alreadySubmitted = () =>
  new ConflictException({
    code: 'ALREADY_SUBMITTED',
    message: '이미 제출한 폼입니다',
  });

// 투표는 바꿀 수 없어야 해서 취소·수정이 되는 일반 응답으로는 받지 않는다
const assertNotVote = (form: Form) => {
  if (form.voteMode) {
    throw new ConflictException({
      code: 'VOTE_FORM',
      message: '투표 폼은 투표로만 낼 수 있습니다',
    });
  }
};

const DRAFT_TTL = 14 * 24 * 60 * 60 * 1000;
const draftCutoff = () => new Date(Date.now() - DRAFT_TTL);

const isDuplicate = (error: unknown) =>
  (error as { driverError?: { code?: string } }).driverError?.code ===
  'ER_DUP_ENTRY';

const draftConflict = () =>
  new ConflictException({
    code: 'DRAFT_CONFLICT',
    message: '다른 곳에서 먼저 저장했습니다. 새로 불러온 뒤 다시 저장해 주세요',
  });

const responseNotFound = () => new NotFoundException('제출한 응답이 없습니다');

const toMine = (r: FormResponse) => ({
  responseId: r.id,
  version: r.version,
  answers: r.answers,
  submittedAt: r.submittedAt,
  updatedAt: r.updatedAt ?? r.submittedAt,
  history: r.history ?? [],
});

const toReceipt = ({ id, submittedAt }: FormResponse) => ({
  responseId: id,
  submittedAt,
  receipt: id.slice(0, 12).toUpperCase(),
});

@Injectable()
export class ResponsesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<Env, true>,
  ) {}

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
        voteMode: form!.voteMode,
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
        const form = await this.lockForm(tx, formId);
        await this.lockUser(tx, user);
        await lockCapacities(tx, formId);
        if (await tx.existsBy(CanceledResponse, { id })) {
          throw new ConflictException({
            code: 'RESPONSE_CANCELED',
            message: '취소한 제출입니다. 새로 제출해 주세요',
          });
        }
        const { content, version } = await this.open(tx, user, form);
        assertNotVote(form!);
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
        await this.attachAnswerFiles(tx, content, user, response, answers);
        await tx.delete(FormDraft, { formId, userId: user.id });
        return toReceipt(response);
      })
      .catch((error: unknown) => {
        if (!isDuplicate(error)) throw error;
        return null;
      });
    if (created) return created;
    // 같은 키의 동시 요청이 먼저 끝났으면 그 결과, 아니면 이미 제출한 사람
    const winner = await replay();
    if (winner) return winner;
    throw alreadySubmitted();
  }

  draft(user: User, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      await this.open(tx, user, await tx.findOneBy(Form, { id: formId }));
      const found = await tx.findOneBy(FormDraft, {
        formId,
        userId: user.id,
        savedAt: MoreThan(draftCutoff()),
      });
      if (!found) throw new NotFoundException('임시 저장한 답이 없습니다');
      const { answersEncrypted, savedAt, draftVersion } = found;
      const answers = JSON.parse(
        decrypt(answersEncrypted, this.key()),
      ) as Submit['answers'];
      return { answers, savedAt, draftVersion };
    });
  }

  saveDraft(user: User, formId: number, dto: SaveDraft) {
    return this.dataSource
      .transaction(async (tx) => {
        const form = await this.lockForm(tx, formId);
        await this.lockUser(tx, user);
        await this.open(tx, user, form);
        assertNotVote(form!);
        const mine = { formId, userId: user.id };
        if (await tx.existsBy(FormSubmission, mine)) throw alreadySubmitted();
        const draftVersion = dto.baseDraftVersion
          ? dto.baseDraftVersion + 1
          : randomInt(1, 2 ** 31);
        const next = {
          answersEncrypted: encrypt(JSON.stringify(dto.answers), this.key()),
          draftVersion,
          savedAt: new Date(),
        };
        if (dto.baseDraftVersion === 0) {
          // 만료된 것만 지운다. 살아 있는 임시 저장이 있으면 insert가 중복으로 실패한다
          const old = await tx.findOneBy(FormDraft, mine);
          if (old && old.savedAt <= draftCutoff()) {
            await tx.delete(FormDraft, mine);
          }
          await tx.insert(FormDraft, { ...mine, ...next });
        } else {
          const { affected } = await tx.update(
            FormDraft,
            {
              ...mine,
              draftVersion: dto.baseDraftVersion,
              savedAt: MoreThan(draftCutoff()),
            },
            next,
          );
          if (!affected) throw draftConflict();
        }
        return { draftVersion, savedAt: next.savedAt };
      })
      .catch((error: unknown) => {
        throw isDuplicate(error) ? draftConflict() : error;
      });
  }

  @Interval(60 * 60 * 1000)
  async deleteExpiredDrafts() {
    await this.dataSource
      .getRepository(FormDraft)
      .delete({ savedAt: LessThanOrEqual(draftCutoff()) });
  }

  /** 익명 비연결 응답은 응답자가 남지 않아 목록에 없다 */
  async myResponses(user: User, { page, size }: MyResponses) {
    const [rows, totalCount] = await this.dataSource
      .getRepository(FormResponse)
      .findAndCount({
        select: {
          id: true,
          formId: true,
          submittedAt: true,
          form: {
            id: true,
            title: true,
            status: true,
            openAt: true,
            closeAt: true,
          },
        },
        relations: { form: true },
        where: { respondentId: user.id },
        order: { submittedAt: 'DESC', id: 'ASC' },
        skip: (page - 1) * size,
        take: size,
      });
    const now = new Date();
    return new Page(
      rows.map((r) => ({
        responseId: r.id,
        formId: r.formId,
        formTitle: r.form.title,
        submittedAt: r.submittedAt,
        status: effectiveStatus(r.form, now),
      })),
      { page, size, totalCount },
    );
  }

  async myResponse(user: User, formId: number) {
    const found = await this.findMine(this.dataSource.manager, user, formId);
    if (!found) throw responseNotFound();
    return toMine(found);
  }

  edit(user: User, formId: number, { answers }: Edit) {
    return this.dataSource.transaction(async (tx) => {
      const form = await this.lockForm(tx, formId);
      await this.lockUser(tx, user);
      await lockCapacities(tx, formId);
      // 응답자는 최신 버전 화면만 보므로 다시 게시했으면 최신 버전으로 검사한다
      const { content, version } = await this.open(tx, user, form);
      assertEditable(form!, new Date());
      const mine = await this.findMine(tx, user, formId);
      if (!mine) throw await this.whyNoResponse(tx, user, formId);
      const checked = checkAnswers(content, answers);
      await assertSeats(tx, formId, checked, mine.id);
      const next = {
        version,
        answers: checked,
        updatedAt: new Date(),
        history: pushHistory(mine),
      };
      await tx.update(FormResponse, mine.id, next);
      // 승인한 답이 바뀌면 다시 검토받는다. 반려는 그대로 둔다
      if (!isDeepStrictEqual(mine.answers, checked)) {
        await tx.delete(ApplicationReview, {
          responseId: mine.id,
          status: 'APPROVED',
        });
      }
      // 답에서 뺀 파일은 이력이 가리키므로 응답에 붙은 채로 둔다
      await this.attachAnswerFiles(tx, content, user, mine, next.answers);
      return toMine(Object.assign(mine, next));
    });
  }

  cancel(user: User, formId: number) {
    return this.dataSource.transaction(async (tx) => {
      const form = await this.lockForm(tx, formId);
      await this.lockUser(tx, user);
      if (!form) throw formNotFound();
      const status = effectiveStatus(form, new Date());
      if (isClosed(status)) throw formClosed();
      const mine = await this.findMine(tx, user, formId);
      if (!mine) throw await this.whyNoResponse(tx, user, formId);
      // 검토와 같은 응답 행을 잠근 뒤에 읽어, 그 사이의 검토 결과도 남긴다
      await tx.findOne(FormResponse, {
        select: { id: true },
        where: { id: mine.id },
        lock: { mode: 'pessimistic_write' },
      });
      const review = await tx.findOne(ApplicationReview, {
        where: { responseId: mine.id },
        lock: { mode: 'pessimistic_read' },
      });
      await tx.insert(CanceledResponse, {
        id: mine.id,
        formId,
        respondentId: user.id,
        submittedAt: mine.submittedAt,
        review: review && {
          status: review.status,
          reason: review.reason,
          reviewedById: review.reviewedById,
          reviewedAt: review.reviewedAt.toISOString(),
        },
      });
      await tx.delete(FormResponse, { id: mine.id });
      await tx.delete(FormSubmission, { formId, userId: user.id });
    });
  }

  private async attachAnswerFiles(
    tx: EntityManager,
    content: VersionContent,
    user: User,
    response: Pick<FormResponse, 'id' | 'formId' | 'respondentId'>,
    answers: Answer[],
  ) {
    const types = new Map(content.questions.map((q) => [q.id, q.type]));
    for (const { questionId, value } of answers) {
      if (types.get(questionId) !== 'FILE') continue;
      await attachFiles(
        tx,
        { formId: response.formId, questionId, uploaderId: user.id },
        value as string[],
        response,
      );
    }
  }

  private findMine(tx: EntityManager, user: User, formId: number) {
    return tx
      .createQueryBuilder(FormResponse, 'r')
      .addSelect('r.history')
      .where({ formId, respondentId: user.id })
      .getOne();
  }

  /** 제출은 했는데 응답을 못 찾으면 익명 비연결 폼이다 */
  private async whyNoResponse(tx: EntityManager, user: User, formId: number) {
    return (await tx.existsBy(FormSubmission, { formId, userId: user.id }))
      ? editNotAllowed('익명 비연결 응답은 수정하거나 취소할 수 없습니다')
      : responseNotFound();
  }

  // 공유 잠금: 제출끼리는 함께 돌고, 상태·설정·대상 변경과 폼 삭제만 기다린다
  private lockForm(tx: EntityManager, formId: number) {
    return tx.findOne(Form, {
      where: { id: formId },
      lock: { mode: 'pessimistic_read' },
    });
  }

  // 한 사람의 임시 저장·제출·수정·취소는 차례로 돈다 (제출 뒤에 임시 저장이 남지 않게)
  private lockUser(tx: EntityManager, user: User) {
    return tx.findOne(User, {
      select: { id: true },
      where: { id: user.id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private key() {
    return this.config.get('TOKEN_ENCRYPTION_KEY', { infer: true });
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
    if (isClosed(status)) throw formClosed();
    if (status !== 'PUBLISHED') {
      throw new HttpException(
        { code: 'FORM_NOT_OPEN', message: '아직 응답을 받지 않는 폼입니다' },
        423,
      );
    }
    if (!(await isTargeted(tx, user, form.id))) {
      throw new ForbiddenException({
        code: 'NOT_ELIGIBLE',
        message: '이 폼의 응답 대상이 아닙니다',
      });
    }
    return latest;
  }
}
