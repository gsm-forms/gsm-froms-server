import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager } from 'typeorm';
import { Repository } from 'typeorm';
import { ineligibleReason } from '../users/profile.js';
import type { User } from '../users/user.entity.js';
import { type FormRole, FormMember } from './form-member.entity.js';

export const formNotFound = () =>
  new NotFoundException('폼을 찾을 수 없습니다');

/** 폼에 대한 사용자의 역할 확인. 폼을 다루는 다른 모듈도 이걸로 권한을 확인한다 */
@Injectable()
export class FormAccess {
  constructor(
    @InjectRepository(FormMember)
    private readonly members: Repository<FormMember>,
  ) {}

  /** 멤버가 아니면 폼이 있는지도 알려주지 않으려고 404, 역할이 모자라면 403. `allowed`가 비면 멤버면 통과 */
  async require(
    formId: number,
    user: User,
    ...allowed: FormRole[]
  ): Promise<FormRole> {
    return this.requireIn(this.members.manager, formId, user, ...allowed);
  }

  /** `require`를 트랜잭션 안에서 한다. 폼 행을 잠근 뒤 다시 확인하면 그 사이 회수·강등된 편집이 저장되지 않는다 */
  async requireIn(
    tx: EntityManager,
    formId: number,
    user: User,
    ...allowed: FormRole[]
  ): Promise<FormRole> {
    const member = await tx.findOneBy(FormMember, { formId, userId: user.id });
    if (!member) throw formNotFound();
    // 공동작업자는 재학생이어야 한다. 수락한 뒤 탈퇴·졸업했으면 막는다
    if (member.role !== 'OWNER' && ineligibleReason(user)) {
      throw new ForbiddenException({
        code: 'NOT_ELIGIBLE',
        message: '재학생만 공동작업에 참여할 수 있습니다',
      });
    }
    if (allowed.length && !allowed.includes(member.role)) {
      throw new ForbiddenException('이 작업을 할 권한이 없습니다');
    }
    return member.role;
  }
}
