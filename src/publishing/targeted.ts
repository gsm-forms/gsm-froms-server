import type { EntityManager } from 'typeorm';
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
  // shortcut: 계정과 명단을 잇는 id가 없어 학번+이름으로 찾는다. DataGSM 학생 id를 저장하면 그것으로 바꾼다
  const student = await tx.findOneBy(RosterStudent, {
    active: true,
    studentNumber: user.studentNumber!,
    name: user.name!,
  });
  return !!student && audience.studentIds.includes(student.id);
}
