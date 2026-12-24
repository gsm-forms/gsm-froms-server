import type { EntityManager } from 'typeorm';
import { rosterWhere } from '../roster/roster-match.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { ineligibleReason } from '../users/profile.js';
import type { User } from '../users/user.entity.js';
import { FormAudience } from './form-audience.entity.js';

/** 응답 자격(재학 등)이 있고 이 폼의 응답 대상인지 */
export async function isTargeted(
  tx: EntityManager,
  user: User,
  formId: number,
): Promise<boolean> {
  if (ineligibleReason(user)) return false;
  const audience = await tx.findOneBy(FormAudience, { formId });
  // 전교생 대상은 명단 저장 뒤에 들어온 학생도 받는다
  if (!audience || audience.type === 'ALL') return true;
  const student = await tx.findOneBy(RosterStudent, rosterWhere(user));
  return !!student && audience.studentIds.includes(student.id);
}
