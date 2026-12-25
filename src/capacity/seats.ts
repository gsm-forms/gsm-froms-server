import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { ApplicationReview } from '../applications/application-review.entity.js';
import { Form } from '../forms/form.entity.js';
import { Question, type QuestionType } from '../questions/question.entity.js';
import {
  type Answer,
  FormResponse,
} from '../responses/form-response.entity.js';
import { OptionCapacity } from './option-capacity.entity.js';

// 좌석을 따로 저장하지 않는다. 선택지를 고른 응답을 그 선택지를 고른 순으로 세워 앞에서 capacity명이 확정, 나머지가 대기다.
// 그래서 응답이 취소되거나 정원이 늘면 다음 대기자가 저절로 확정된다

const LIMITABLE: QuestionType[] = ['SINGLE_CHOICE', 'MULTI_CHOICE', 'DROPDOWN'];

type Option = Pick<OptionCapacity, 'questionId' | 'optionId'>;
/** responseIds: 이 선택지를 고른 응답들, 고른 순 */
export type OptionSeats = OptionCapacity & { responseIds: string[] };

/** 정원을 둘 수 있는 선택지면 그 질문 */
export const limitableQuestion = <
  Q extends Pick<Question, 'id' | 'type' | 'options'>,
>(
  questions: Q[],
  optionId: string,
) =>
  questions.find(
    (q) =>
      LIMITABLE.includes(q.type) && q.options?.some((o) => o.id === optionId),
  );

const picked = (answers: Answer[], { questionId, optionId }: Option) =>
  answers.some(
    (a) =>
      a.questionId === questionId &&
      (Array.isArray(a.value)
        ? a.value.includes(optionId)
        : a.value === optionId),
  );

type Picker = Pick<
  FormResponse,
  'id' | 'answers' | 'submittedAt' | 'updatedAt' | 'history'
>;

/** 이 선택지를 계속 골라 온 시작 시각. 수정해도 그대로 두면 자리를 지키고, 새로 고르면 뒤에 선다 */
function pickedSince(r: Picker, option: Option): number {
  let since = (r.updatedAt ?? r.submittedAt).getTime();
  // shortcut: 이력은 최근 20개라 21번 넘게 고치면 순번이 뒤로 밀린다. 문제가 되면 고른 시각을 저장한다
  for (const past of (r.history ?? []).toReversed()) {
    if (!picked(past.answers, option)) break;
    since = Date.parse(past.submittedAt);
  }
  return since;
}

// shortcut: 지금 유형으로만 판단한다. RANKING으로 받은 답이 있는 질문을 MULTI_CHOICE로 바꾸면 그 답도 세므로, 문제가 되면 응답 버전의 유형을 본다
export const pickers = (responses: Picker[], option: Option) =>
  responses
    .filter((r) => picked(r.answers, option))
    .map((r) => ({ id: r.id, since: pickedSince(r, option) }))
    .sort((a, b) => a.since - b.since || a.id.localeCompare(b.id))
    .map((r) => r.id);

/** 이 응답의 자리. 고르지 않았으면 null, waitingNumber는 1부터 */
export function seatOf(
  { capacity, responseIds }: Pick<OptionSeats, 'capacity' | 'responseIds'>,
  responseId: string | undefined,
) {
  const at = responseId ? responseIds.indexOf(responseId) : -1;
  if (at < 0) return null;
  return at < capacity
    ? { status: 'CONFIRMED' as const, waitingNumber: null }
    : { status: 'WAITING' as const, waitingNumber: at - capacity + 1 };
}

// shortcut: 답이 JSON이라 전부 읽어 센다. 1인 1응답이라 전교생 수가 상한이고, 그보다 커지면 좌석 테이블로 옮긴다
/** 자리를 가질 수 있는 응답들. 반려한 신청은 빠지고, `keep`은 반려 상태여도 넣는다 */
export async function loadResponses(
  tx: EntityManager,
  formId: number,
  keep?: string,
) {
  const rejected = new Set(
    (
      await tx.findBy(ApplicationReview, {
        status: 'REJECTED',
        response: { formId },
      })
    ).map((r) => r.responseId),
  );
  rejected.delete(keep!);
  const all = await tx.find(FormResponse, {
    select: {
      id: true,
      answers: true,
      submittedAt: true,
      updatedAt: true,
      history: true,
    },
    where: { formId },
  });
  return all.filter((r) => !rejected.has(r.id));
}

/** 지금 적용되는 정원들. 익명·투표 폼이거나, 지웠거나 유형이 바뀐 선택지의 정원은 빼고 준다 */
export async function loadSeats(
  tx: EntityManager,
  formId: number,
  keep?: string,
): Promise<OptionSeats[]> {
  const rows = await tx.find(OptionCapacity, {
    where: { formId },
    order: { questionId: 'ASC', optionId: 'ASC' },
  });
  if (!rows.length) return [];
  const limitable = {
    id: formId,
    anonymity: 'NAMED',
    voteMode: false,
  } as const;
  if (!(await tx.existsBy(Form, limitable))) return [];
  const questions = await tx.findBy(Question, { formId });
  const responses = await loadResponses(tx, formId, keep);
  return rows
    .filter((c) => limitableQuestion(questions, c.optionId))
    .map((c) => Object.assign(c, { responseIds: pickers(responses, c) }));
}

/**
 * 폼의 정원 행을 잠근다. 정원이 있는 폼의 제출은 한 줄로 선다.
 * 트랜잭션의 첫 일반 SELECT보다 먼저 불러야 앞사람의 응답이 보인다 (REPEATABLE READ)
 */
export const lockCapacities = (tx: EntityManager, formId: number) =>
  tx.find(OptionCapacity, {
    where: { formId },
    lock: { mode: 'pessimistic_write' },
  });

const noCapacity = (full: OptionSeats[]) =>
  new ConflictException({
    code: 'NO_CAPACITY',
    message: '정원이 찼어요',
    details: full.map((c) => ({
      field: `answers.${c.questionId}`,
      message: '정원이 찼어요',
    })),
  });

/**
 * 대기 중인 신청은 승인할 수 없다. 승인 알림이 가도 자리는 대기로 남기 때문이다.
 * 반려한 신청을 다시 승인하면(reinstating) 원래 순번으로 돌아와 누가 밀려날 때도 409. lockCapacities로 잠근 뒤에 부른다
 */
export async function assertApprovable(
  tx: EntityManager,
  formId: number,
  responseId: string,
  reinstating: boolean,
) {
  const full = (await loadSeats(tx, formId, responseId)).filter(
    (c) =>
      seatOf(c, responseId)?.status === 'WAITING' ||
      (reinstating &&
        c.responseIds.includes(responseId) &&
        c.responseIds.length > c.capacity),
  );
  if (full.length) throw noCapacity(full);
}

/** 대기열을 끈 선택지가 다 찼으면 409. 수정이면 이미 가진 자리는 그대로 둔다. lockCapacities로 잠근 뒤에 부른다 */
export async function assertSeats(
  tx: EntityManager,
  formId: number,
  answers: Answer[],
  editing?: string,
) {
  const full = (await loadSeats(tx, formId)).filter(
    (c) =>
      !c.waitlist &&
      picked(answers, c) &&
      !(editing && c.responseIds.includes(editing)) &&
      c.responseIds.length >= c.capacity,
  );
  if (full.length) throw noCapacity(full);
}
