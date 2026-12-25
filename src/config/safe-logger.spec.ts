import { QueryFailedError } from 'typeorm';
import { SafeLogger } from './safe-logger.js';

describe('SafeLogger', () => {
  const logged = (...args: [unknown, ...unknown[]]) => {
    const lines: string[] = [];
    const write = (s: unknown) => lines.push(String(s)) > 0;
    const spies = [process.stdout, process.stderr].map((stream) =>
      vi.spyOn(stream, 'write').mockImplementation(write),
    );
    new SafeLogger('Test').error(...args);
    spies.forEach((s) => s.mockRestore());
    return lines.join('');
  };
  const dbError = () =>
    new QueryFailedError(
      'INSERT INTO form_responses(answers) VALUES (?)',
      ['비밀답'],
      Object.assign(new Error("Duplicate entry '비밀답' for key 'x'"), {
        code: 'ER_DUP_ENTRY',
        sql: "INSERT INTO form_responses(answers) VALUES ('비밀답')",
      }),
    );

  it.each([
    ['오류만', [dbError()]],
    ['메시지와 함께', ['알림 저장 실패', dbError()]],
    ['드라이버 오류', [dbError().driverError]],
  ] as [string, [unknown, ...unknown[]]][])(
    'DB 오류의 값은 남기지 않고 코드는 남긴다: %s',
    (_, args) => {
      const text = logged(...args);
      expect(text).not.toContain('비밀답');
      expect(text).toContain('ER_DUP_ENTRY');
      expect(text).toContain('safe-logger.spec');
    },
  );

  it('다른 오류는 그대로 남긴다', () => {
    expect(logged(new Error('disk full'))).toContain('disk full');
  });
});
