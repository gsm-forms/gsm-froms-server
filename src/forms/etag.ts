export const etag = (revision: number) => `"${revision}"`;

// If-Match는 강한 비교라 약한 ETag(W/)는 받지 않는다 (RFC 9110). 형식이 틀리면 null
export function parseIfMatch(header: string | undefined): number | null {
  const match = /^"(\d+)"$/.exec(header?.trim() ?? '');
  return match ? Number(match[1]) : null;
}
