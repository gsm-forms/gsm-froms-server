import { ForbiddenException, HttpException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { formNotFound } from '../forms/form-access.service.js';
import type { Form } from '../forms/form.entity.js';
import { FormReport } from '../reports/form-report.entity.js';
import type { User } from '../users/user.entity.js';
import { FormVersion } from './form-version.entity.js';
import {
  closedTime,
  effectiveStatus,
  formClosed,
  isClosed,
} from './publishing.rules.js';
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
  // 안내 화면용. 제목은 응답자가 보는 게시 버전의 것이다
  const { title } = latest.content;
  if (isClosed(status) || status === 'PAUSED') {
    // 신고로 정지한 폼은 다시 열 수 없고, 제목도 알리지 않는다
    const suspended = await tx.existsBy(FormReport, {
      formId: form.id,
      status: 'SUSPENDED',
    });
    if (isClosed(status)) {
      throw formClosed(
        suspended ? undefined : { title, closeAt: closedTime(form) },
      );
    }
    throw new HttpException(
      suspended
        ? { code: 'FORM_SUSPENDED', message: '신고 처리로 정지된 폼입니다' }
        : {
            code: 'FORM_PAUSED',
            message: '잠시 응답을 받지 않는 폼입니다',
            details: { title },
          },
      423,
    );
  }
  if (status !== 'PUBLISHED') {
    const { openAt, closeAt } = form;
    throw new HttpException(
      {
        code: 'FORM_NOT_OPEN',
        message: '아직 응답을 받지 않는 폼입니다',
        details: { title, openAt, closeAt },
      },
      423,
    );
  }
  if (!(await isTargeted(tx, user, form.id))) {
    throw new ForbiddenException({
      code: 'NOT_ELIGIBLE',
      message: '이 폼의 응답 대상이 아닙니다',
      details: { title },
    });
  }
  return latest;
}
