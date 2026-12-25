import { ForbiddenException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Form } from '../forms/form.entity.js';
import { FormReport } from '../reports/form-report.entity.js';
import { FormVersion } from './form-version.entity.js';
import { effectiveStatus, isClosed } from './publishing.rules.js';

const notPublic = (details?: object) =>
  new ForbiddenException({
    code: 'RESULT_NOT_PUBLIC',
    message: '공개된 결과가 아닙니다',
    details,
  });

/**
 * 마감 뒤(공개 시각이 있으면 그 뒤)에 `canSee`를 통과한 사람에게만 게시 버전(최신 순)을 준다.
 * 폼이 없어도, 게시한 적이 없어도 같은 403이다.
 * 볼 수 있는 사람이 때만 이른 경우에는 안내용으로 제목과 공개 시각(모르면 null)을 담는다
 */
export async function openResults(
  tx: EntityManager,
  form: Form | null,
  canSee: (form: Form) => boolean | Promise<boolean>,
) {
  if (
    !form ||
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
  const now = new Date();
  const closed = isClosed(effectiveStatus(form, now));
  const { closeAt, resultPublishAt } = form;
  if (!closed || (resultPublishAt && resultPublishAt > now)) {
    // 마감 전이면 마감 시각을 알아야 하고, 공개 예약이 더 늦으면 그 시각이다
    const opensAfter = closed ? resultPublishAt : closeAt;
    const publicAt =
      opensAfter && resultPublishAt && resultPublishAt > opensAfter
        ? resultPublishAt
        : opensAfter;
    throw notPublic({ title: versions[0].content.title, publicAt });
  }
  return { form, versions };
}
