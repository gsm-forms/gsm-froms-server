import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import {
  ANONYMITIES,
  type Form,
  type FormStatus,
} from '../forms/form.entity.js';
import type { VersionContent } from './form-version.entity.js';

export const STATUS_ACTIONS = [
  'PUBLISH',
  'SCHEDULE',
  'PAUSE',
  'RESUME',
  'CLOSE',
  'ARCHIVE',
] as const;
export type StatusAction = (typeof STATUS_ACTIONS)[number];

const TRANSITIONS: Record<
  StatusAction,
  { from: FormStatus[]; to: FormStatus }
> = {
  PUBLISH: { from: ['DRAFT', 'SCHEDULED'], to: 'PUBLISHED' },
  SCHEDULE: { from: ['DRAFT', 'SCHEDULED', 'PAUSED'], to: 'SCHEDULED' },
  PAUSE: { from: ['SCHEDULED', 'PUBLISHED'], to: 'PAUSED' },
  RESUME: { from: ['PAUSED'], to: 'PUBLISHED' },
  CLOSE: { from: ['SCHEDULED', 'PUBLISHED', 'PAUSED'], to: 'CLOSED' },
  ARCHIVE: { from: ['DRAFT', 'CLOSED'], to: 'ARCHIVED' },
};

export const invalidPeriod = (message: string) =>
  new BadRequestException({ code: 'INVALID_PERIOD', message });

/** 시각을 앞당기는 변경인지. 없던 시각을 새로 정하는 것도 앞당기는 것이다 */
export const isEarlier = (
  after: Date | null | undefined,
  before: Date | null,
) => !!after && (!before || after < before);

type Period = Pick<Form, 'openAt' | 'closeAt' | 'editUntil'>;

/** 저장된 상태에 지난 시간을 반영한 상태. 예약 작업이 아직 안 돌았어도 같은 판단을 한다 */
export function effectiveStatus(
  { status, openAt, closeAt }: Pick<Form, 'status' | 'openAt' | 'closeAt'>,
  now: Date,
): FormStatus {
  const running = ['SCHEDULED', 'PUBLISHED', 'PAUSED'].includes(status);
  if (running && closeAt && closeAt <= now) return 'CLOSED';
  if (status === 'SCHEDULED' && openAt && openAt <= now) return 'PUBLISHED';
  return status;
}

/** effectiveStatus가 PUBLISHED인 폼(f)을 고르는 SQL. 함께 고친다 */
export const PUBLISHED_SQL =
  "((f.status = 'PUBLISHED' OR (f.status = 'SCHEDULED' AND f.openAt <= :now)) AND (f.closeAt IS NULL OR f.closeAt > :now))";

export const isClosed = (status: FormStatus) =>
  status === 'CLOSED' || status === 'ARCHIVED';

/**
 * 마감된 폼이 실제로 마감한 시각. 저장한 상태가 아직 마감 전이면 예정 시각이 지난 것이라 closeAt이다.
 * 기록이 생기기 전에 마감한 폼은 알 수 없어 null
 */
export const closedTime = ({
  status,
  closeAt,
  closedAt,
}: Pick<Form, 'status' | 'closeAt' | 'closedAt'>) =>
  closedAt ?? (isClosed(status) ? null : closeAt);

export const formClosed = (details?: object) =>
  new HttpException(
    { code: 'FORM_CLOSED', message: '마감된 폼입니다', details },
    HttpStatus.GONE,
  );

export function checkPeriod({ openAt, closeAt, editUntil }: Period) {
  if (openAt && closeAt && closeAt <= openAt) {
    throw invalidPeriod('마감 시각은 시작 시각보다 뒤여야 합니다');
  }
  if (editUntil && openAt && editUntil <= openAt) {
    throw invalidPeriod('수정 기한은 시작 시각보다 뒤여야 합니다');
  }
  if (editUntil && closeAt && editUntil > closeAt) {
    throw invalidPeriod('수정 기한은 마감 시각을 넘을 수 없습니다');
  }
}

/** 동작을 적용한 다음 상태와 게시 시각 */
export function transition(
  form: Pick<Form, 'status' | 'openAt' | 'closeAt' | 'editUntil'>,
  action: StatusAction,
  publishAt: Date | undefined,
  now: Date,
): { status: FormStatus; openAt: Date | null } {
  const { from, to } = TRANSITIONS[action];
  const current = effectiveStatus(form, now);
  if (!from.includes(current)) {
    throw new ConflictException({
      code: 'INVALID_TRANSITION',
      message: `${current} 상태에서는 ${action}할 수 없습니다`,
    });
  }
  let { openAt } = form;
  if (action === 'SCHEDULE') {
    openAt = publishAt ?? openAt;
    if (!openAt || openAt <= now) {
      throw invalidPeriod('예약 게시 시각은 지금보다 뒤여야 합니다');
    }
  } else if (action === 'PUBLISH') {
    openAt = now; // 지금 게시하면 바로 응답을 받는다
  }
  // 열리기 전에 일시정지한 폼은 재개해도 예약 시각을 기다린다. 바로 열려면 재개 후 PUBLISH
  const status =
    action === 'RESUME' && openAt && openAt > now ? 'SCHEDULED' : to;
  if (status === 'PUBLISHED' || status === 'SCHEDULED') {
    checkPeriod({ ...form, openAt });
  }
  return { status, openAt };
}

/**
 * 게시한 적이 있으면 덜 익명인 쪽으로 바꿀 수 없다. 응답이 없어도 마찬가지다(화면에서 익명이라 보고 쓰는 중일 수 있다).
 * 응답이 있으면 UNLINKED로도 바꿀 수 없다(이미 저장한 응답에는 응답자가 남아 있다)
 */
export function assertAnonymityKept(
  before: Form['anonymity'],
  after: Form['anonymity'],
  published: boolean,
  hasResponses: boolean,
) {
  const locked = (message: string) =>
    new ConflictException({ code: 'ANONYMITY_LOCKED', message });
  if (published && ANONYMITIES.indexOf(after) < ANONYMITIES.indexOf(before)) {
    throw locked('게시한 뒤에는 익명성을 낮출 수 없습니다');
  }
  if (hasResponses && after === 'UNLINKED' && before !== 'UNLINKED') {
    throw locked('응답을 받은 뒤에는 익명 비연결로 바꿀 수 없습니다');
  }
}

/**
 * 투표 폼의 표 수를 숨길 때인지. 받는 중에는 숫자가 바뀌는 것과 미제출자 명단을 비교하면
 * 방금 투표한 사람의 선택이 드러난다
 */
export const votesSealed = (
  form: Pick<Form, 'voteMode' | 'status' | 'openAt' | 'closeAt'>,
  now = new Date(),
) => form.voteMode && !isClosed(effectiveStatus(form, now));

/** 투표는 마감 뒤에도 표를 하나씩 보여주지 않는다. 제출 시각으로 누구 표인지 맞춰 볼 수 있다 */
export function assertNotVote({ voteMode }: Pick<Form, 'voteMode'>) {
  if (voteMode) {
    throw new ForbiddenException({
      code: 'VOTE_FORM',
      message: '투표 폼은 개별 응답을 볼 수 없습니다',
    });
  }
}

/** 투표 폼은 선택형 질문 하나짜리다 */
export function voteQuestion({ questions }: VersionContent) {
  const [question] = questions;
  if (
    questions.length !== 1 ||
    !['SINGLE_CHOICE', 'MULTI_CHOICE', 'DROPDOWN'].includes(question.type)
  ) {
    throw new BadRequestException({
      code: 'VALIDATION_FAILED',
      message: '투표 폼은 선택형 질문 하나로만 만들 수 있습니다',
    });
  }
  return question;
}
