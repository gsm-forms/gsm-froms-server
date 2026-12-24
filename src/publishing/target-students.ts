import { type EntityManager, In } from 'typeorm';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { FormAudience } from './form-audience.entity.js';

/** 지금 응답 대상인 재학생. 응답 자격 확인처럼 ALL은 설정 뒤에 들어온 학생도 넣는다 */
export async function targetStudents(tx: EntityManager, formId: number) {
  const audience = await tx.findOneBy(FormAudience, { formId });
  return tx.find(RosterStudent, {
    where: {
      active: true,
      ...(audience &&
        audience.type !== 'ALL' && { id: In(audience.studentIds) }),
    },
    order: { studentNumber: 'ASC', id: 'ASC' },
  });
}
