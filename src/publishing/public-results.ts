import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Form } from '../forms/form.entity.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormVersion } from './form-version.entity.js';
import { effectiveStatus, isClosed } from './publishing.rules.js';

const notPublic = () =>
  new ForbiddenException({
    code: 'RESULT_NOT_PUBLIC',
    message: '공개된 결과가 아닙니다',
  });

/**
 * 마감 뒤(공개 시각이 있으면 그 뒤)에 `canSee`를 통과한 사람에게만 게시 버전(최신 순)을 준다.
 * 폼이 없어도, 게시한 적이 없어도 같은 403이다
 */
export async function openResults(
  tx: EntityManager,
  form: Form | null,
  canSee: (form: Form) => boolean | Promise<boolean>,
) {
  const now = new Date();
  if (
    !form ||
    !isClosed(effectiveStatus(form, now)) ||
    (form.resultPublishAt && form.resultPublishAt > now) ||
    !(await canSee(form)) ||
    // 신고로 정지한 폼은 마감돼 있어도 기각 전까지 공개하지 않는다
    (await tx.existsBy(FormReport, { formId: form.id, status: 'SUSPENDED' }))
  ) {
    throw notPublic();
  }
  const versions = await tx.find(FormVersion, {
    where: { formId: form.id },
    order: { version: 'DESC' },
  });
  if (!versions.length) throw notPublic();
  return { form, versions };
}
