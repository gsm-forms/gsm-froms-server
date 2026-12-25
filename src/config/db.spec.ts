import { escapeLike, isDuplicateEntry } from './db.js';

describe('escapeLike', () => {
  it('와일드카드를 이스케이프한다', () => {
    expect(escapeLike('a%b_c\\')).toBe('a\\%b\\_c\\\\');
  });
});

describe('isDuplicateEntry', () => {
  it('TypeORM 오류와 드라이버 오류를 모두 알아본다', () => {
    expect(isDuplicateEntry({ code: 'ER_DUP_ENTRY' })).toBe(true);
    expect(isDuplicateEntry({ driverError: { code: 'ER_DUP_ENTRY' } })).toBe(
      true,
    );
    expect(isDuplicateEntry(new Error())).toBe(false);
  });
});
