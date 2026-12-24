import type { EntityManager } from 'typeorm';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { DiscordLink } from './discord-link.entity.js';

/** Discord를 연동한 학생의 roster id → Discord ID. 제출 확인(submittedStudentIds)과 같이 학번+이름으로 잇는다 */
export async function linkedStudents(
  tx: EntityManager,
): Promise<Map<number, string>> {
  const rows = await tx
    .createQueryBuilder(DiscordLink, 'd')
    .innerJoin('d.user', 'u')
    .innerJoin(
      RosterStudent,
      'r',
      'r.studentNumber = u.studentNumber AND r.name = u.name AND r.active = true',
    )
    .select('r.id', 'id')
    .addSelect('d.discordId', 'discordId')
    .getRawMany<{ id: number; discordId: string }>();
  return new Map(rows.map((r) => [r.id, r.discordId]));
}
