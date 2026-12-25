import { ForbiddenException, HttpException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { formNotFound } from '../forms/form-access.service.js';
import type { Form } from '../forms/form.entity.js';
import type { User } from '../users/user.entity.js';
import { FormVersion } from './form-version.entity.js';
import { effectiveStatus, formClosed, isClosed } from './publishing.rules.js';
import { isTargeted } from './targeted.js';

/** 지금 이 사용자가 응답할 수 있는 폼인지 확인하고 최신 게시 버전을 돌려준다 */
export async function openForm(
  tx: EntityManager,
  user: User,
  form: Form | null,
) {
  if (!form) throw formNotFound();
  const latest = await tx.findOne(FormVersion, {
    where: { formId: form.id },
    order: { version: 'DESC' },
  });
  const status = effectiveStatus(form, new Date());
  // 게시한 적 없는 폼은 있는지도 알려주지 않는다
  if (!latest || status === 'DRAFT') throw formNotFound();
  if (isClosed(status)) throw formClosed();
  if (status !== 'PUBLISHED') {
    throw new HttpException(
      { code: 'FORM_NOT_OPEN', message: '아직 응답을 받지 않는 폼입니다' },
      423,
    );
  }
  if (!(await isTargeted(tx, user, form.id))) {
    throw new ForbiddenException({
      code: 'NOT_ELIGIBLE',
      message: '이 폼의 응답 대상이 아닙니다',
    });
  }
  return latest;
}
