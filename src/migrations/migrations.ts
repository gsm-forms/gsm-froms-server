import { Init1796363299491 } from './1796363299491-Init.js';
import { DataGsmTokens1796395874742 } from './1796395874742-DataGsmTokens.js';
import { OidcStates1796397033538 } from './1796397033538-OidcStates.js';
import { Locks1796399856818 } from './1796399856818-Locks.js';
import { Forms1797081007765 } from './1797081007765-Forms.js';
import { Questions1797170000000 } from './1797170000000-Questions.js';
import { Logic1797250000000 } from './1797250000000-Logic.js';
import { Roster1797400000000 } from './1797400000000-Roster.js';
import { Publishing1798005807604 } from './1798005807604-Publishing.js';
import { Responses1798007252712 } from './1798007252712-Responses.js';
import { DiscordLinks1798100000000 } from './1798100000000-DiscordLinks.js';
import { Applications1798108476193 } from './1798108476193-Applications.js';
import { Notifications1798108505802 } from './1798108505802-Notifications.js';
import { FormInvitations1798108533389 } from './1798108533389-FormInvitations.js';
import { Templates1798108534238 } from './1798108534238-Templates.js';
import { Drafts1798108541453 } from './1798108541453-Drafts.js';
import { FormReports1798108556892 } from './1798108556892-FormReports.js';
import { Reminders1798108630493 } from './1798108630493-Reminders.js';
import { Files1798108706901 } from './1798108706901-Files.js';
import { ResultExports1798108983125 } from './1798108983125-ResultExports.js';
import { OptionCapacities1798200000000 } from './1798200000000-OptionCapacities.js';
import { FormSlots1798300000000 } from './1798300000000-FormSlots.js';
import { VoteMode1798400000000 } from './1798400000000-VoteMode.js';
import { UserStudentId1798500000000 } from './1798500000000-UserStudentId.js';
import { CanceledApplications1798600000000 } from './1798600000000-CanceledApplications.js';
import { ExportSnapshot1798700000000 } from './1798700000000-ExportSnapshot.js';
import { ReminderSentAt1798800000000 } from './1798800000000-ReminderSentAt.js';
import { FormKind1798900000000 } from './1798900000000-FormKind.js';
import { FormUpdatedBy1799000000000 } from './1799000000000-FormUpdatedBy.js';
import { LogicSubmit1799100000000 } from './1799100000000-LogicSubmit.js';
import { TemplateRevision1799200000000 } from './1799200000000-TemplateRevision.js';
import { FormClosedAt1799300000000 } from './1799300000000-FormClosedAt.js';
import { SlotReservations1799400000000 } from './1799400000000-SlotReservations.js';
import { DropSlotReservations1799500000000 } from './1799500000000-DropSlotReservations.js';
import { DropDrafts1799600000000 } from './1799600000000-DropDrafts.js';

// 새 마이그레이션을 만들면 여기에 순서대로 추가한다 (glob을 쓰지 않는 이유는 config/typeorm.options.ts 참고)
export const migrations = [
  Init1796363299491,
  DataGsmTokens1796395874742,
  OidcStates1796397033538,
  Locks1796399856818,
  Forms1797081007765,
  Questions1797170000000,
  Logic1797250000000,
  Roster1797400000000,
  Publishing1798005807604,
  Responses1798007252712,
  DiscordLinks1798100000000,
  Applications1798108476193,
  Notifications1798108505802,
  FormInvitations1798108533389,
  Templates1798108534238,
  Drafts1798108541453,
  FormReports1798108556892,
  Reminders1798108630493,
  Files1798108706901,
  ResultExports1798108983125,
  OptionCapacities1798200000000,
  FormSlots1798300000000,
  VoteMode1798400000000,
  UserStudentId1798500000000,
  CanceledApplications1798600000000,
  ExportSnapshot1798700000000,
  ReminderSentAt1798800000000,
  FormKind1798900000000,
  FormUpdatedBy1799000000000,
  LogicSubmit1799100000000,
  TemplateRevision1799200000000,
  FormClosedAt1799300000000,
  SlotReservations1799400000000,
  DropSlotReservations1799500000000,
  DropDrafts1799600000000,
];
