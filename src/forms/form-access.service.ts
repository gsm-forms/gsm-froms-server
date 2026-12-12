import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
    const member = await this.members.findOneBy({ formId, userId: user.id });
    if (!member) throw formNotFound();
    if (allowed.length && !allowed.includes(member.role)) {
      throw new ForbiddenException('이 작업을 할 권한이 없습니다');
    }
    return member.role;
  }
}
