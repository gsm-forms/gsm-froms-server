import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { FormAccess } from '../forms/form-access.service.js';
import { FormMember } from '../forms/form-member.entity.js';
import { Form } from '../forms/form.entity.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  isSameStudent,
  ROSTER_JOIN,
  rosterWhere,
} from '../roster/roster-match.js';
import { RosterStudent } from '../roster/roster-student.entity.js';
import { ineligibleReason } from '../users/profile.js';
import { User } from '../users/user.entity.js';
import type { ChangeRole, Invite } from './collaborators.schema.js';
import {
  FormInvitation,
  type InvitationStatus,
} from './form-invitation.entity.js';
import { lockForm } from '../forms/form-edit.js';

const ACTIVE: InvitationStatus[] = ['PENDING', 'ACCEPTED'];

const collaboratorNotFound = () =>
  new NotFoundException('공동작업자를 찾을 수 없습니다');
const invitationNotFound = () =>
  new NotFoundException('초대를 찾을 수 없습니다');

const toCollaborator = ({
  id,
  studentId,
  student,
  role,
  status,
}: FormInvitation) => ({
  id,
  studentId,
  name: student.name,
  studentNumber: student.studentNumber,
  role,
  status,
});

@Injectable()
export class CollaboratorsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
    private readonly notifications: NotificationsService,
  ) {}

  async list(user: User, formId: number) {
    await this.access.require(formId, user, 'OWNER');
    const rows = await this.dataSource.getRepository(FormInvitation).find({
      relations: { student: true },
      where: { formId, status: In(ACTIVE) },
      order: { id: 'ASC' },
    });
    return rows.map(toCollaborator);
  }

  async invite(user: User, formId: number, { studentId, role }: Invite) {
    await this.access.require(formId, user, 'OWNER');
    const invited = await this.locked(formId, async (tx, form) => {
      const student = await tx.findOneBy(RosterStudent, {
        id: studentId,
        active: true,
      });
      if (!student) throw new NotFoundException('학생을 찾을 수 없습니다');
      if (isSameStudent(student, user)) {
        throw new BadRequestException('자기 자신은 초대할 수 없습니다');
      }
      const existing = await tx.findOneBy(FormInvitation, {
        formId,
        studentId,
      });
      if (existing && ACTIVE.includes(existing.status)) {
        throw new ConflictException({
          code: 'ALREADY_INVITED',
          message: '이미 초대한 학생이에요',
        });
      }
      const { id } = await tx.save(FormInvitation, {
        id: existing?.id,
        formId,
        studentId,
        userId: null,
        role,
        status: 'PENDING',
      });
      // 아직 로그인한 적 없는 학생은 계정이 없어 알림 없이 받은 초대 목록에서만 본다
      const accounts = await tx
        .createQueryBuilder(User, 'u')
        .innerJoin(RosterStudent, 'r', ROSTER_JOIN)
        .where('r.id = :studentId', { studentId })
        .getMany();
      return { id, formTitle: form.title, accounts };
    });
    for (const account of invited.accounts) {
      if (ineligibleReason(account)) continue;
      await this.notifications.notify({
        userId: account.id,
        type: 'COLLABORATOR_INVITED',
        title: '공동작업에 초대받았어요',
        body: `'${invited.formTitle}' 폼의 공동작업 초대가 도착했어요.`,
        // 수락하기 전에는 폼을 열 수 없어, 받은 초대가 보이는 홈으로 보낸다
        link: '/',
        // 다시 초대하면 같은 행을 되살리므로 시각으로 구분한다
        dedupeKey: `invite:${invited.id}:${Date.now()}`,
      });
    }
    return { id: invited.id, status: 'PENDING' };
  }

  async changeRole(
    user: User,
    formId: number,
    id: number,
    { role }: ChangeRole,
  ) {
    await this.access.require(formId, user, 'OWNER');
    return this.locked(formId, async (tx) => {
      const invitation = await this.collaborator(tx, formId, id);
      await tx.update(FormInvitation, id, { role });
      if (invitation.userId) {
        await tx.update(
          FormMember,
          { formId, userId: invitation.userId },
          { role },
        );
      }
      invitation.role = role;
      return toCollaborator(invitation);
    });
  }

  /** 권한 회수 또는 초대 취소. 멤버에서 빼므로 다음 요청부터 접근할 수 없다 */
  async revoke(user: User, formId: number, id: number): Promise<void> {
    await this.access.require(formId, user, 'OWNER');
    await this.locked(formId, async (tx) => {
      const { userId } = await this.collaborator(tx, formId, id);
      await tx.update(FormInvitation, id, { status: 'REVOKED', userId: null });
      if (userId) await tx.delete(FormMember, { formId, userId });
    });
  }

  async received(user: User) {
    const studentIds = await this.studentIds(user);
    if (!studentIds.length) return [];
    const rows = await this.dataSource.getRepository(FormInvitation).find({
      relations: { form: true },
      where: { studentId: In(studentIds), status: 'PENDING' },
      order: { id: 'DESC' },
    });
    if (!rows.length) return [];
    // 초대는 소유자만 하므로 초대한 사람은 폼의 OWNER다
    const owners = await this.dataSource.getRepository(FormMember).find({
      relations: { user: true },
      where: { formId: In(rows.map((r) => r.formId)), role: 'OWNER' },
    });
    const ownerByForm = new Map(owners.map((m) => [m.formId, m.user]));
    return rows.map(({ id, formId, form, role }) => ({
      id,
      formId,
      formTitle: form.title,
      invitedBy: ownerByForm.get(formId)?.name ?? null,
      invitedByStudentNumber: ownerByForm.get(formId)?.studentNumber ?? null,
      role,
    }));
  }

  async accept(user: User, id: number) {
    if (ineligibleReason(user)) {
      throw new ForbiddenException({
        code: 'NOT_ELIGIBLE',
        message: '재학생만 초대를 수락할 수 있습니다',
      });
    }
    return this.respond(user, id, async (tx, { formId, role, status }) => {
      if (status === 'REVOKED') {
        throw new GoneException({
          code: 'INVITATION_REVOKED',
          message: '회수된 초대입니다',
        });
      }
      if (status !== 'PENDING') throw invitationNotFound();
      // 이미 멤버인 계정의 역할(특히 OWNER)은 덮어쓰지 않는다
      if (await tx.existsBy(FormMember, { formId, userId: user.id })) {
        throw new ConflictException({
          code: 'ALREADY_MEMBER',
          message: '이미 참여 중인 폼이에요',
        });
      }
      await tx.insert(FormMember, { formId, userId: user.id, role });
      await tx.update(FormInvitation, id, {
        status: 'ACCEPTED',
        userId: user.id,
      });
      return { formId, role };
    });
  }

  async decline(user: User, id: number): Promise<void> {
    await this.respond(user, id, async (tx, { status }) => {
      if (status !== 'PENDING') throw invitationNotFound();
      await tx.update(FormInvitation, id, { status: 'DECLINED' });
    });
  }

  /** 초대받은 본인에게만 초대를 넘긴다. 남의 초대는 있는지도 알려주지 않는다 */
  private async respond<T>(
    user: User,
    id: number,
    work: (tx: EntityManager, invitation: FormInvitation) => Promise<T>,
  ) {
    const found = await this.dataSource
      .getRepository(FormInvitation)
      .findOneBy({ id });
    if (!found || !(await this.studentIds(user)).includes(found.studentId)) {
      throw invitationNotFound();
    }
    return this.locked(found.formId, async (tx) =>
      work(tx, await tx.findOneByOrFail(FormInvitation, { id })),
    );
  }

  /** 로그인 계정의 roster id */
  private async studentIds(user: User): Promise<number[]> {
    if (ineligibleReason(user)) return [];
    const rows = await this.dataSource
      .getRepository(RosterStudent)
      .findBy(rosterWhere(user));
    return rows.map((r) => r.id);
  }

  private async collaborator(tx: EntityManager, formId: number, id: number) {
    const invitation = await tx.findOne(FormInvitation, {
      relations: { student: true },
      where: { id, formId, status: In(ACTIVE) },
    });
    if (!invitation) throw collaboratorNotFound();
    return invitation;
  }

  // 같은 폼의 초대 변경은 폼 행 잠금으로 한 줄로 세운다. 수락과 회수가 겹쳐 권한이 남지 않게 한다
  private locked<T>(
    formId: number,
    work: (tx: EntityManager, form: Form) => Promise<T>,
  ) {
    return this.dataSource.transaction(async (tx) => {
      const form = await lockForm(tx, formId);
      return work(tx, form);
    });
  }
}
