import type { User } from '../users/user.entity.js';
import type { RosterStudent } from './roster-student.entity.js';

// 계정(u)과 명단(r)은 DataGSM 학생 id로 잇는다.
// shortcut: id를 저장하기 전에 로그인한 계정은 학번+이름으로 잇는다. 모든 users 행에 id가 차면 뺀다
export const ROSTER_JOIN =
  '(r.datagsmId = u.datagsmStudentId OR (u.datagsmStudentId IS NULL AND r.studentNumber = u.studentNumber AND r.name = u.name)) AND r.active = true';

/** 명단에서 빠진 행까지 찾는 조건. 응답 자격(ineligibleReason)을 통과한 계정에만 쓴다 */
export const rosterIdentity = (user: User) =>
  user.datagsmStudentId
    ? { datagsmId: user.datagsmStudentId }
    : { studentNumber: user.studentNumber!, name: user.name! };

/** 계정의 재학 중인 명단 행을 찾는 조건 */
export const rosterWhere = (user: User) => ({
  ...rosterIdentity(user),
  active: true,
});

export const isSameStudent = (student: RosterStudent, user: User) =>
  user.datagsmStudentId
    ? student.datagsmId === user.datagsmStudentId
    : student.studentNumber === user.studentNumber &&
      student.name === user.name;
