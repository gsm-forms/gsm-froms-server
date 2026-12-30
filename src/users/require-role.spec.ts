import { requireFormCreator, requireStudent } from './require-role.js';
import type { User } from './user.entity.js';

describe('requireStudent, requireFormCreator', () => {
  it.each<[Partial<User>, boolean, boolean]>([
    [{ objectType: 'STUDENT', studentRole: 'GENERAL_STUDENT' }, true, true],
    [{ objectType: 'STUDENT', studentRole: 'STUDENT_COUNCIL' }, true, true],
    [{ objectType: 'STUDENT', studentRole: 'GRADUATE' }, true, false],
    [{ objectType: 'STUDENT', studentRole: 'WITHDRAWN' }, true, false],
    [{ objectType: 'TEACHER', studentRole: null }, false, true],
    [{ objectType: null, studentRole: null }, false, false],
  ])('%o → 학생 %s, 폼 생성 %s', (user, student, creator) => {
    const passes = (check: (user: User) => void) => {
      try {
        check(user as User);
        return true;
      } catch {
        return false;
      }
    };
    expect(passes(requireStudent)).toBe(student);
    expect(passes(requireFormCreator)).toBe(creator);
  });
});
