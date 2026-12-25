/** UNIQUE·PK가 겹쳐 저장하지 못한 오류 */
export function isDuplicateEntry(error: unknown) {
  const { code, driverError } = error as {
    code?: string;
    driverError?: { code?: string };
  };
  return (driverError?.code ?? code) === 'ER_DUP_ENTRY';
}

/** LIKE의 와일드카드를 글자 그대로 찾도록 이스케이프 */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
