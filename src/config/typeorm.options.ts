import type { DataSourceOptions } from 'typeorm';
import { OptionCapacity } from '../capacity/option-capacity.entity.js';
import { ApplicationReview } from '../applications/application-review.entity.js';
import { DataGsmToken } from '../auth/datagsm-token.entity.js';
import { DiscordLink } from '../discord/discord-link.entity.js';
import { Template } from '../templates/template.entity.js';
import { OidcState } from '../auth/oidc-state.entity.js';
import { Session } from '../auth/session.entity.js';
import { StoredFile } from '../files/file.entity.js';
import { FormMember } from '../forms/form-member.entity.js';
import { Form } from '../forms/form.entity.js';
import { FormSection } from '../questions/form-section.entity.js';
import { LogicRule } from '../logic/logic-rule.entity.js';
import { Question } from '../questions/question.entity.js';
import { LockRow } from '../locks/lock.entity.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { RosterSync } from '../roster/roster-sync.entity.js';
import { FormAudience } from '../publishing/form-audience.entity.js';
import { FormVersion } from '../publishing/form-version.entity.js';
import { CanceledResponse } from '../responses/canceled-response.entity.js';
import { FormDraft } from '../responses/form-draft.entity.js';
import { FormResponse } from '../responses/form-response.entity.js';
import { FormSubmission } from '../responses/form-submission.entity.js';
import { FormInvitation } from '../collaborators/form-invitation.entity.js';
import { ResultExport } from '../results/result-export.entity.js';
import { NotificationSetting } from '../notifications/notification-setting.entity.js';
import { Notification } from '../notifications/notification.entity.js';
import { ReminderCampaign } from '../reminders/reminder-campaign.entity.js';
import { ReminderRecipient } from '../reminders/reminder-recipient.entity.js';
import { ReminderSchedule } from '../reminders/reminder-schedule.entity.js';
import { FormReport } from '../reports/form-report.entity.js';
import { migrations } from '../migrations/migrations.js';
import { FormSlot } from '../slots/form-slot.entity.js';
import { SlotReservation } from '../slots/slot-reservation.entity.js';
import { User } from '../users/user.entity.js';
import type { Env } from './env.schema.js';

export type DbEnv = Pick<
  Env,
  'DB_HOST' | 'DB_PORT' | 'DB_USER' | 'DB_PASSWORD' | 'DB_NAME'
>;

// 앱과 마이그레이션 CLI가 같은 설정을 쓴다.
// 경로 glob 대신 클래스 목록을 쓰는 이유: e2e(Vitest)는 .ts를, 빌드는 .js를 실행해서 한 glob으로 둘 다 못 찾는다.
export const typeOrmOptions = (env: DbEnv) =>
  ({
    type: 'mysql',
    host: env.DB_HOST,
    port: env.DB_PORT,
    username: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    timezone: 'Z', // 서버는 UTC로 저장
    entities: [
      User,
      Session,
      DataGsmToken,
      OidcState,
      LockRow,
      Form,
      FormMember,
      FormSection,
      Question,
      LogicRule,
      RosterStudent,
      RosterSync,
      FormVersion,
      FormAudience,
      FormResponse,
      FormSubmission,
      FormDraft,
      CanceledResponse,
      DiscordLink,
      ApplicationReview,
      FormInvitation,
      ResultExport,
      Notification,
      NotificationSetting,
      ReminderCampaign,
      ReminderRecipient,
      ReminderSchedule,
      StoredFile,
      FormReport,
      Template,
      OptionCapacity,
      FormSlot,
      SlotReservation,
    ], // 새 엔티티는 여기에 추가
    migrations,
    synchronize: false, // 스키마 변경은 마이그레이션으로만
  }) satisfies DataSourceOptions;
