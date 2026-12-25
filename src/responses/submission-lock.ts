import type { EntityManager } from 'typeorm';
import { Form } from '../forms/form.entity.js';
import { User } from '../users/user.entity.js';

/**
 * 제출·투표·임시 저장·수정·취소가 함께 쓰는 잠금. 순서(폼 → 사용자)가 다르면 교착될 수 있어 한곳에 둔다.
 * - 폼은 공유 잠금: 제출끼리는 함께 돌고, 상태·설정·대상 변경과 폼 삭제만 기다린다
 * - 사용자는 배타 잠금: 한 사람의 요청은 차례로 돈다 (제출 뒤에 임시 저장이 남지 않게)
 */
export async function lockForSubmission(
  tx: EntityManager,
  user: User,
  formId: number,
) {
  const form = await tx.findOne(Form, {
    where: { id: formId },
    lock: { mode: 'pessimistic_read' },
  });
  await tx.findOne(User, {
    select: { id: true },
    where: { id: user.id },
    lock: { mode: 'pessimistic_write' },
  });
  return form;
}
