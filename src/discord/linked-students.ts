import type { EntityManager } from 'typeorm';
import { NotificationSetting } from '../notifications/notification-setting.entity.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { DiscordLink } from './discord-link.entity.js';

/** Discord를 연동한 학생의 roster id → Discord ID와 DM 수신 여부. 제출 확인(submittedStudentIds)과 같이 학번+이름으로 잇는다 */
export async function linkedStudents(
  tx: EntityManager,
): Promise<Map<number, { discordId: string; dmEnabled: boolean }>> {
  const rows = await tx
    .createQueryBuilder(DiscordLink, 'd')
    .innerJoin('d.user', 'u')
    .innerJoin(
      RosterStudent,
      'r',
      'r.studentNumber = u.studentNumber AND r.name = u.name AND r.active = true',
    )
    // 설정 행이 없으면 받는 것으로 본다
    .leftJoin(NotificationSetting, 'n', 'n.userId = d.userId')
    .select('r.id', 'id')
    .addSelect('d.discordId', 'discordId')
    .addSelect('COALESCE(n.discordDm, 1)', 'dmEnabled')
    .getRawMany<{
      id: number;
      discordId: string;
      dmEnabled: number | string;
    }>();
  return new Map(
    rows.map((r) => [
      r.id,
      { discordId: r.discordId, dmEnabled: Number(r.dmEnabled) === 1 },
    ]),
  );
}
