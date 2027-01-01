import type { EntityManager } from 'typeorm';
import { rosterIdentity } from '../roster/roster-match.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { ineligibleReason } from '../users/profile.js';
import type { User } from '../users/user.entity.js';
import { FormAudience } from './form-audience.entity.js';

/** 계정의 명단 행. 재학 중인 행이 있으면 그것을 고른다 */
export const findRosterStudent = (tx: EntityManager, user: User) =>
  tx.findOne(RosterStudent, {
    where: rosterIdentity(user),
    order: { active: 'DESC' },
  });

/** 응답 자격(재학 등)이 있고 이 폼의 응답 대상인지 */
export async function isTargeted(
  tx: EntityManager,
  user: User,
  formId: number,
): Promise<boolean> {
  if (ineligibleReason(user)) return false;
  const student = await findRosterStudent(tx, user);
  // 로그인 때 받은 프로필은 졸업·자퇴가 늦게 반영되므로 명단에서 빠졌는지 따로 본다
  if (student && !student.active) return false;
  const audience = await tx.findOneBy(FormAudience, { formId });
  // 전교생 대상은 명단 저장 뒤에 들어온 학생도 받는다
  if (!audience || audience.type === 'ALL') return true;
  return !!student && audience.studentIds.includes(student.id);
}

/** isTargeted의 대상(a) 조건을 SQL로 쓴 것. 응답 자격은 따로 확인한다. 함께 고친다 */
export const TARGETED_SQL =
  "(a.formId IS NULL OR a.type = 'ALL' OR JSON_CONTAINS(a.studentIds, :studentId))";
