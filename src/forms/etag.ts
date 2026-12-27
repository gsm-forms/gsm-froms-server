import type { Response } from 'express';

export const etag = (revision: number) => `"${revision}"`;

// If-Match는 강한 비교라 약한 ETag(W/)는 받지 않는다 (RFC 9110). 형식이 틀리면 null
export function parseIfMatch(header: string | undefined): number | null {
  const match = /^"(\d+)"$/.exec(header?.trim() ?? '');
  return match ? Number(match[1]) : null;
}

/** 편집한 뒤의 새 revision을 ETag로 내려주고 결과만 돌려준다 */
export async function replyWithEtag<T>(
  res: Response,
  edited: Promise<{ result: T; revision: number }>,
): Promise<T> {
  const { result, revision } = await edited;
  res.setHeader('ETag', etag(revision));
  return result;
}
