import { BadRequestException } from '@nestjs/common';
import { type EntityManager, In, IsNull } from 'typeorm';
import { StoredFile } from './file.entity.js';

/** 제출하는 답의 파일을 응답에 붙인다. 본인이 그 질문에 올린 파일이 아니면 400 */
export async function attachFiles(
  tx: EntityManager,
  where: { formId: number; questionId: number; uploaderId: number },
  ids: string[],
  { id: responseId, respondentId }: { id: string; respondentId: number | null },
): Promise<void> {
  // 제출을 수정할 때 이미 이 응답에 붙어 있는 파일은 그대로 둔다
  const kept = await tx.countBy(StoredFile, {
    ...where,
    id: In(ids),
    responseId,
  });
  const { affected } = await tx.update(
    StoredFile,
    { ...where, id: In(ids), responseId: IsNull() },
    {
      responseId,
      // 익명 비연결 폼은 누가 올렸는지도, 신원이 담겼을 수 있는 파일 이름도 남기지 않는다
      ...(respondentId === null && {
        uploaderId: null,
        name: () => "CONCAT('file.', SUBSTRING_INDEX(name, '.', -1))",
      }),
    },
  );
  if (kept + (affected ?? 0) === ids.length) return;
  throw new BadRequestException({
    code: 'VALIDATION_FAILED',
    message: '응답을 확인해 주세요',
    details: [
      {
        field: `answers.${where.questionId}`,
        message: '파일을 다시 올려 주세요',
      },
    ],
  });
}

/** 폼에 연결할 수 있는 표지인지 */
export const isCoverOf = (files: EntityManager, formId: number, id: string) =>
  files.existsBy(StoredFile, {
    id,
    formId,
    questionId: IsNull(),
  });
