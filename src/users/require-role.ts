import { ForbiddenException } from '@nestjs/common';
import type { User } from './user.entity.js';

/** 서비스 운영자(`OPERATOR_EMAILS`)만 통과시킨다 */
export function requireOperator(user: User, operators: string[]) {
  if (!operators.includes(user.email)) {
    throw new ForbiddenException('서비스 운영자만 사용할 수 있습니다');
  }
}

/** 재학생만 통과시킨다. 졸업·탈퇴해도 objectType은 STUDENT로 남는다 */
export function requireStudent(user: User) {
  if (
    user.objectType !== 'STUDENT' ||
    user.studentRole === 'GRADUATE' ||
    user.studentRole === 'WITHDRAWN'
  ) {
    throw new ForbiddenException('재학생만 사용할 수 있습니다');
  }
}
