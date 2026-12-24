import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { User } from '../users/user.entity.js';
import { FormAccess } from './form-access.service.js';
import type { FormMember, FormRole } from './form-member.entity.js';

const access = (role: FormRole | null) =>
  new FormAccess({
    manager: { findOneBy: vi.fn().mockResolvedValue(role && { role }) },
  } as unknown as Repository<FormMember>);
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

describe('FormAccess.require', () => {
  it('멤버가 아니면 404', async () => {
    await expect(access(null).require(1, user)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('허용 역할이 없으면 멤버면 통과', async () => {
    await expect(access('VIEWER').require(1, user)).resolves.toBe('VIEWER');
  });

  it('역할이 모자라면 403', async () => {
    await expect(
      access('VIEWER').require(1, user, 'OWNER', 'EDITOR'),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      access('EDITOR').require(1, user, 'OWNER', 'EDITOR'),
    ).resolves.toBe('EDITOR');
  });

  it('탈퇴한 공동작업자는 403, 소유자는 통과', async () => {
    const withdrawn = { ...student, studentRole: 'WITHDRAWN' } as User;
    await expect(
      access('RESULT_MANAGER').require(1, withdrawn),
    ).rejects.toMatchObject({ response: { code: 'NOT_ELIGIBLE' } });
    await expect(access('OWNER').require(1, withdrawn)).resolves.toBe('OWNER');
  });
});
