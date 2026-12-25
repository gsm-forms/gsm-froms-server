import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { User } from '../users/user.entity.js';
import { FormAccess } from './form-access.service.js';
import { assertRevision, lockForm, requireIfMatch } from './form-edit.js';
import { Form } from './form.entity.js';

/** 폼 내용(제목·설명·표지·섹션·질문·분기)을 고치는 공통 절차 */
@Injectable()
export class FormEditor {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: FormAccess,
  ) {}

  /**
   * 편집 가능한 폼에 대한 변경을 한 트랜잭션으로 실행하고 폼 revision을 올린다.
   * `ifMatch`가 `undefined`면 확인하지 않고, `null`(헤더 없음·형식 오류)이면 428이다.
   * 폼 행을 잠가서 같은 폼의 순서 변경이 서로 엇갈리지 않게 한다.
   */
  async edit<T>(
    user: User,
    formId: number,
    ifMatch: number | null | undefined,
    fn: (tx: EntityManager) => Promise<T>,
  ): Promise<{ result: T; revision: number }> {
    // 멤버가 아니면 If-Match보다 먼저 404를 줘서 폼이 있는지 드러내지 않는다
    await this.access.require(formId, user, 'OWNER', 'EDITOR');
    requireIfMatch(ifMatch);
    return this.dataSource.transaction(async (tx) => {
      const form = await lockForm(tx, formId);
      await this.access.requireIn(tx, formId, user, 'OWNER', 'EDITOR');
      // 게시 후에는 일시정지해야 고칠 수 있고, 재개하면 새 버전이 발행된다 (publishing/)
      if (form.status !== 'DRAFT' && form.status !== 'PAUSED') {
        throw new ConflictException({
          code: 'PUBLISHED_IMMUTABLE',
          message: '게시된 폼은 일시정지한 뒤에 고칠 수 있습니다',
        });
      }
      if (ifMatch !== undefined) await assertRevision(tx, form, ifMatch);
      const result = await fn(tx);
      await tx.update(Form, formId, {
        updatedById: user.id,
        revision: () => 'revision + 1',
      });
      return { result, revision: form.revision + 1 };
    });
  }
}
