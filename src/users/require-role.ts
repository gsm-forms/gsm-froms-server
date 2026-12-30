import { ForbiddenException } from '@nestjs/common';
import type { User } from './user.entity.js';

/** 서비스 운영자(`OPERATOR_EMAILS`)만 통과시킨다 */
export function requireOperator(user: User, operators: string[]) {
  if (!operators.includes(user.email)) {
    throw new ForbiddenException('서비스 운영자만 사용할 수 있습니다');
  }
}

/** 졸업·탈퇴생도 통과한다 */
export function requireStudent(user: User) {
  if (user.objectType !== 'STUDENT') {
    throw new ForbiddenException('학생만 사용할 수 있습니다');
  }
}

/** 폼을 만들고 대상을 고를 수 있는 사람: 교사와 재학생 */
export function requireFormCreator(user: User) {
  if (user.objectType === 'TEACHER') return;
  if (
    user.objectType !== 'STUDENT' ||
    user.studentRole === 'GRADUATE' ||
    user.studentRole === 'WITHDRAWN'
  ) {
    throw new ForbiddenException('교사와 재학생만 사용할 수 있습니다');
  }
}
