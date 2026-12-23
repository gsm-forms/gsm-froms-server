import type { EntityManager } from 'typeorm';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { RosterStudent } from '../roster/roster-student.entity.js';

/** 제출한 학생의 roster id. 응답 자격 확인과 같이 학번+이름으로 잇는다 */
export async function submittedStudentIds(
  tx: EntityManager,
  formId: number,
): Promise<number[]> {
  const rows = await tx
    .createQueryBuilder(FormSubmission, 's')
    .innerJoin('s.user', 'u')
    .innerJoin(
      RosterStudent,
      'r',
      'r.studentNumber = u.studentNumber AND r.name = u.name AND r.active = true',
    )
    .select('r.id', 'id')
    .where('s.formId = :formId', { formId })
    .getRawMany<{ id: number }>();
  return rows.map((r) => r.id);
}
