import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { User } from '../users/user.entity.js';
import { FormAccess } from './form-access.service.js';
import type { FormMember, FormRole } from './form-member.entity.js';

const access = (role: FormRole | null) =>
  new FormAccess({
    findOneBy: vi.fn().mockResolvedValue(role && { role }),
  } as unknown as Repository<FormMember>);
const user = { id: 1 } as User;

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
});
