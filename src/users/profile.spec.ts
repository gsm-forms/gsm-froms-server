import { ineligibleReason } from './profile.js';
import type { User } from './user.entity.js';

const student = {
  status: 'ACTIVE',
  objectType: 'STUDENT',
  name: '테스트',
  studentRole: 'GENERAL_STUDENT',
  studentNumber: 1101,
  grade: 1,
  classNum: 1,
} satisfies Partial<User>;

describe('ineligibleReason', () => {
  it.each<[Partial<User>, string | null]>([
    [{}, null],
    [{ studentRole: 'STUDENT_COUNCIL' }, null],
    [{ objectType: null }, 'NOT_STUDENT'],
    [{ objectType: 'TEACHER', status: 'PENDING' }, 'NOT_STUDENT'],
    [{ studentRole: 'WITHDRAWN', status: 'PENDING' }, 'WITHDRAWN'],
    [{ studentRole: 'GRADUATE', studentNumber: null }, 'GRADUATED'],
    [{ status: 'PENDING', grade: null }, 'PENDING'],
    [{ name: null }, 'MISSING_STUDENT_INFO'],
    [{ studentRole: null }, 'MISSING_STUDENT_INFO'],
    [{ studentNumber: null }, 'MISSING_STUDENT_INFO'],
    [{ grade: null }, 'MISSING_STUDENT_INFO'],
    [{ classNum: null }, 'MISSING_STUDENT_INFO'],
  ])('%o → %s', (change, reason) => {
    expect(ineligibleReason({ ...student, ...change } as User)).toBe(reason);
  });
});
