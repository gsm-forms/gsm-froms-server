import { ForbiddenException } from '@nestjs/common';
import type { User } from './user.entity.js';

/** 서비스 운영자(`OPERATOR_EMAILS`)만 통과시킨다 */
export function requireOperator(user: User, operators: string[]) {
  if (!operators.includes(user.email)) {
    throw new ForbiddenException('서비스 운영자만 사용할 수 있습니다');
  }
}

/** 졸업·탈퇴생도 통과한다. 재학생만 받으려면 `requireEnrolled`를 쓴다 */
export function requireStudent(user: User) {
  if (user.objectType !== 'STUDENT') {
    throw new ForbiddenException('학생만 사용할 수 있습니다');
  }
}

export function requireEnrolled(user: User) {
  requireStudent(user);
  if (user.studentRole === 'GRADUATE' || user.studentRole === 'WITHDRAWN') {
    throw new ForbiddenException('재학생만 사용할 수 있습니다');
  }
}
