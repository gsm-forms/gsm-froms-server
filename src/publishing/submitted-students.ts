import type { EntityManager } from 'typeorm';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { ROSTER_JOIN } from '../roster/roster-match.js';
import { RosterStudent } from '../roster/roster-student.entity.js';

/** 제출한 학생의 roster id */
export async function submittedStudentIds(
  tx: EntityManager,
  formId: number,
): Promise<number[]> {
  const rows = await tx
    .createQueryBuilder(FormSubmission, 's')
    .innerJoin('s.user', 'u')
    .innerJoin(RosterStudent, 'r', ROSTER_JOIN)
    .select('r.id', 'id')
    .where('s.formId = :formId', { formId })
    .getRawMany<{ id: number }>();
  return rows.map((r) => r.id);
}
