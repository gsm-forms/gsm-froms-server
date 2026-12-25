import type { User } from './user.entity.js';

export type IneligibleReason =
  | 'NOT_STUDENT'
  | 'WITHDRAWN'
  | 'GRADUATED'
  | 'PENDING'
  | 'MISSING_STUDENT_INFO';

// 여러 사유에 해당하면 위에서부터. 승인 전 교사는 승인돼도 응답할 수 없으니 NOT_STUDENT가 먼저다
export function ineligibleReason(user: User): IneligibleReason | null {
  if (user.objectType !== 'STUDENT') return 'NOT_STUDENT';
  if (user.studentRole === 'WITHDRAWN') return 'WITHDRAWN';
  if (user.studentRole === 'GRADUATE') return 'GRADUATED';
  if (user.status !== 'ACTIVE') return 'PENDING';
  const required = [
    user.name,
    user.studentRole,
    user.studentNumber,
    user.grade,
    user.classNum,
  ];
  return required.includes(null) ? 'MISSING_STUDENT_INFO' : null;
}

export function toProfile(user: User, discordLinked: boolean) {
  const reason = ineligibleReason(user);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    studentNumber: user.studentNumber,
    grade: user.grade,
    classNum: user.classNum,
    eligible: reason === null,
    ineligibleReason: reason,
    syncedAt: user.syncedAt,
    discordLinked,
  };
}
