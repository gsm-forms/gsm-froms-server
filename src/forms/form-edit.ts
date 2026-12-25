import { ConflictException, HttpException, HttpStatus } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { User } from '../users/user.entity.js';
import { formNotFound } from './form-access.service.js';
import { Form } from './form.entity.js';

export async function findForm(tx: EntityManager, formId: number) {
  const form = await tx.findOneBy(Form, { id: formId });
  if (!form) throw formNotFound();
  return form;
}

/** 폼 행을 잠근다. 편집·게시·파일·정원·슬롯이 같은 잠금으로 차례를 지킨다 */
export async function lockForm(tx: EntityManager, formId: number) {
  const form = await tx.findOne(Form, {
    where: { id: formId },
    lock: { mode: 'pessimistic_write' },
  });
  if (!form) throw formNotFound();
  return form;
}

/** If-Match 헤더가 없거나 형식이 틀리면(null) 428 */
export function requireIfMatch(
  revision: number | null | undefined,
): asserts revision is number | undefined {
  if (revision !== null) return;
  throw new HttpException(
    {
      code: 'PRECONDITION_REQUIRED',
      message: 'If-Match 헤더에 GET으로 받은 ETag가 필요합니다',
    },
    HttpStatus.PRECONDITION_REQUIRED,
  );
}

export const revisionConflict = (details?: object) =>
  new ConflictException({
    code: 'REVISION_CONFLICT',
    message: '다른 곳에서 먼저 수정했습니다. 새로 불러온 뒤 다시 시도하세요',
    details,
  });

/** 어긋나면 누가 언제 고쳤는지 담아 409. 편집자가 아닌 변경(예약 작업 등)이면 updatedBy는 null */
export async function assertRevision(
  tx: EntityManager,
  form: Pick<Form, 'revision' | 'updatedById' | 'updatedAt'>,
  revision: number,
) {
  if (form.revision === revision) return;
  const editor = form.updatedById
    ? await tx.findOneBy(User, { id: form.updatedById })
    : null;
  throw revisionConflict({
    updatedBy: editor && { id: editor.id, name: editor.name },
    updatedAt: form.updatedAt,
  });
}
