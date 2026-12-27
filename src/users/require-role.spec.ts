import { requireStudent } from './require-role.js';
import type { User } from './user.entity.js';

describe('requireStudent', () => {
  it.each<[Partial<User>, boolean]>([
    [{ objectType: 'STUDENT', studentRole: 'GENERAL_STUDENT' }, true],
    [{ objectType: 'STUDENT', studentRole: 'STUDENT_COUNCIL' }, true],
    [{ objectType: 'STUDENT', studentRole: 'GRADUATE' }, false],
    [{ objectType: 'STUDENT', studentRole: 'WITHDRAWN' }, false],
    [{ objectType: 'TEACHER', studentRole: null }, false],
  ])('%o → %s', (user, allowed) => {
    const check = () => requireStudent(user as User);
    if (allowed) expect(check).not.toThrow();
    else expect(check).toThrow('재학생만 사용할 수 있습니다');
  });
});
