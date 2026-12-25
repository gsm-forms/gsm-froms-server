import type { EntityManager } from 'typeorm';
import { FormVersion } from './form-version.entity.js';

/** 폼 id → 마지막으로 게시한 제목. 폼의 title은 편집 중인 것이라 응답자에게 보이지 않는다 */
export async function publishedTitles(tx: EntityManager, formIds: number[]) {
  if (!formIds.length) return new Map<number, string>();
  const rows = await tx
    .createQueryBuilder(FormVersion, 'v')
    .select('v.formId', 'formId')
    .addSelect("v.content->>'$.title'", 'title')
    .where('v.formId IN (:...formIds)', { formIds })
    .andWhere(
      'v.version = (SELECT MAX(x.version) FROM form_versions x WHERE x.formId = v.formId)',
    )
    .getRawMany<{ formId: number; title: string }>();
  return new Map(rows.map((r) => [r.formId, r.title]));
}
