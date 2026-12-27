import type { DataSource, EntityManager } from 'typeorm';
import type { FormAccess } from '../forms/form-access.service.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { User } from '../users/user.entity.js';
import { CollaboratorsService } from './collaborators.service.js';
import type { InvitationStatus } from './form-invitation.entity.js';

const student = {
  id: 1,
  objectType: 'STUDENT',
  studentRole: 'GENERAL_STUDENT',
  status: 'ACTIVE',
  name: '학생',
  studentNumber: 1101,
  grade: 1,
  classNum: 1,
};
const user = student as User;

function setup(status: InvitationStatus, isMember = false) {
  const invitation = { id: 5, formId: 7, studentId: 9, role: 'VIEWER', status };
  const insert = vi.fn();
  const tx = {
    findOne: vi.fn().mockResolvedValue({ id: 7 }),
    findOneByOrFail: vi.fn().mockResolvedValue(invitation),
    existsBy: vi.fn().mockResolvedValue(isMember),
    insert,
    update: vi.fn(),
  } as unknown as EntityManager;
  const service = new CollaboratorsService(
    {
      getRepository: () => ({
        findOneBy: vi.fn().mockResolvedValue(invitation),
        findBy: vi.fn().mockResolvedValue([{ id: 9 }]),
      }),
      transaction: (fn: (t: EntityManager) => unknown) => fn(tx),
    } as unknown as DataSource,
    {} as FormAccess,
    {} as NotificationsService,
  );
  return { service, insert };
}

describe('CollaboratorsService.accept', () => {
  it('대기 중인 초대를 수락하면 그 역할의 멤버가 된다', async () => {
    const { service, insert } = setup('PENDING');
    await expect(service.accept(user, 5)).resolves.toEqual({
      formId: 7,
      role: 'VIEWER',
    });
    expect(insert).toHaveBeenCalledOnce();
  });

  it.each([
    ['재학생이 아니면', 'PENDING', false, 'WITHDRAWN', 'NOT_ELIGIBLE'],
    ['이미 멤버면', 'PENDING', true, 'GENERAL_STUDENT', 'ALREADY_MEMBER'],
    ['회수됐으면', 'REVOKED', false, 'GENERAL_STUDENT', 'INVITATION_REVOKED'],
  ] as const)(
    '%s 멤버로 넣지 않는다',
    async (_, status, isMember, studentRole, code) => {
      const { service, insert } = setup(status, isMember);
      await expect(
        service.accept({ ...student, studentRole } as User, 5),
      ).rejects.toMatchObject({ response: { code } });
      expect(insert).not.toHaveBeenCalled();
    },
  );
});

describe('CollaboratorsService.invite', () => {
  async function invite(accounts: object[]) {
    const notify = vi.fn();
    const query = {
      innerJoin: () => query,
      where: () => query,
      getMany: async () => accounts,
    };
    const tx = {
      findOne: vi.fn().mockResolvedValue({ id: 7, title: '협업 폼' }),
      findOneBy: vi
        .fn()
        .mockResolvedValueOnce({ id: 9, studentNumber: 1102, name: '초대' })
        .mockResolvedValue(null),
      save: vi.fn().mockResolvedValue({ id: 5 }),
      createQueryBuilder: () => query,
    } as unknown as EntityManager;
    const service = new CollaboratorsService(
      {
        transaction: (fn: (t: EntityManager) => unknown) => fn(tx),
      } as unknown as DataSource,
      { require: vi.fn() } as unknown as FormAccess,
      { notify } as unknown as NotificationsService,
    );
    await expect(
      service.invite(user, 7, { studentId: 9, role: 'VIEWER' }),
    ).resolves.toEqual({ id: 5, status: 'PENDING' });
    return notify;
  }

  it('초대받은 학생의 계정 중 자격이 있는 계정에만 알린다', async () => {
    const notify = await invite([
      { ...student, id: 2 },
      { ...student, id: 3, studentRole: 'WITHDRAWN' },
    ]);
    expect(notify).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        userId: 2,
        type: 'COLLABORATOR_INVITED',
        link: '/',
      }),
    );
  });

  it('로그인한 적 없는 학생은 알림 없이 초대만 한다', async () => {
    expect(await invite([])).not.toHaveBeenCalled();
  });
});
