import { inflateRawSync } from 'node:zlib';
import type { VersionContent } from '../publishing/form-version.entity.js';
import { toCsv, toTable, toXlsx } from './export.rules.js';

/** zip의 모든 XML을 이어 붙인다 (중앙 디렉터리를 따라 읽는다) */
const sheetXml = (zip: Buffer) => {
  let out = '';
  const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1');
  let at = zip.readUInt32LE(end + 16);
  for (let i = zip.readUInt16LE(end + 10); i > 0; i--) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const local = zip.readUInt32LE(at + 42);
    const start =
      local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    out += (method === 8 ? inflateRawSync(data) : data).toString();
    at +=
      46 +
      zip.readUInt16LE(at + 28) +
      zip.readUInt16LE(at + 30) +
      zip.readUInt16LE(at + 32);
  }
  return out;
};

const question = (id: number, type: string) => ({
  id,
  type,
  title: `q${id}`,
  options: [
    { id: 'a', label: '사과' },
    { id: 'b', label: '배' },
  ],
  rows: [{ id: 'r', label: '행' }],
});
const content = {
  questions: [
    question(1, 'RANKING'),
    question(2, 'GRID'),
    question(3, 'SHORT_TEXT'),
  ],
} as unknown as VersionContent;
const response = {
  version: 1,
  submittedAt: new Date('2026-12-24T00:00:00Z'),
  respondent: { name: '홍길동', studentNumber: 1101 },
  answers: [
    { questionId: 1, value: ['b', 'a'] },
    { questionId: 2, value: { r: 'a' } },
    { questionId: 3, value: '=1+1,"x"' },
  ],
};
const versions = [{ version: 1, content }];

describe('toTable', () => {
  it('라벨로 바꾸고 KST 시각을 쓴다', () => {
    expect(toTable(versions, [response], true, null)[1]).toEqual([
      '2026-12-24 09:00:00',
      '홍길동',
      1101,
      '배 > 사과',
      '행: 사과',
      '=1+1,"x"',
    ]);
  });

  it('익명이면 응답자 열이 없고 고른 질문만 담는다', () => {
    expect(toTable(versions, [response], false, [3])).toEqual([
      ['제출 시각(KST)', 'q3'],
      ['2026-12-24 09:00:00', '=1+1,"x"'],
    ]);
  });
});

describe('toTable 여러 버전', () => {
  it('지운 질문의 열도 남기고 제목은 새 버전, 라벨은 응답한 버전을 쓴다', () => {
    const version = (
      n: number,
      title: string,
      label: string,
      extra = false,
    ) => ({
      version: n,
      content: {
        questions: [
          {
            ...question(1, 'SINGLE_CHOICE'),
            title,
            options: [{ id: 'a', label }],
          },
          ...(extra ? [question(9, 'SHORT_TEXT')] : []),
        ],
      } as unknown as VersionContent,
    });
    const at = { submittedAt: new Date(0), respondent: null };
    const table = toTable(
      [
        version(1, '옛 제목', '옛 라벨', true),
        version(2, '새 제목', '새 라벨'),
      ],
      [
        { ...at, version: 1, answers: [{ questionId: 1, value: 'a' }] },
        { ...at, version: 2, answers: [] },
      ],
      true,
      null,
    );
    expect(table[0].slice(3)).toEqual(['새 제목', 'q9']);
    // 무응답과 지워진 계정은 빈칸
    expect(table[1].slice(1)).toEqual(['', '', '옛 라벨', '']);
    expect(table[2].slice(1)).toEqual(['', '', '', '']);
  });
});

describe('toTable 파일 답', () => {
  const answered = {
    ...response,
    answers: [{ questionId: 4, value: ['f1', 'f2'] }],
  };
  const table = (named: boolean) =>
    toTable(
      [
        {
          version: 1,
          content: {
            questions: [question(4, 'FILE')],
          } as unknown as VersionContent,
        },
      ],
      [answered],
      named,
      null,
      [
        { id: 'f1', name: '1101 과제.pdf' },
        { id: 'f2', name: '사진.png' },
      ],
    )[1].at(-1);

  it('실명 폼은 파일 이름을 쓴다', () => {
    expect(table(true)).toBe('1101 과제.pdf, 사진.png');
  });

  it('익명 폼은 이름 없이 내려받기 주소를 쓴다', () => {
    expect(table(false)).toBe('/api/v1/files/f1, /api/v1/files/f2');
  });
});

describe('toCsv', () => {
  it('전각 기호와 줄바꿈으로 시작해도 막는다', () => {
    const csv = toCsv([['＝1', '＋1', '－1', '＠a', '\n=1', 'a=1']]).toString();
    expect(csv).toBe(`\uFEFF"'＝1","'＋1","'－1","'＠a","'\n=1","a=1"\r\n`);
  });

  it('수식으로 시작하는 글자를 막고 숫자는 그대로 둔다', () => {
    const csv = toCsv([
      ['=1+1', '+a', '-a', '@a', '\tx', 'a"b', -3],
    ]).toString();
    expect(csv).toBe(`\uFEFF"'=1+1","'+a","'-a","'@a","'\tx","a""b",-3\r\n`);
  });
});

describe('toXlsx', () => {
  it('제어 문자를 빼고 수식 대신 문자열로 쓴다', async () => {
    const xml = sheetXml(await toXlsx([['가\u0000나', '=1+1', 3]]));
    expect(xml).toContain('가나');
    expect(xml).toContain('=1+1');
    expect(xml).not.toContain('<f>');
    expect(xml).toContain('<v>3</v>');
  });

  it('xlsx(zip)를 만든다', async () => {
    const file = await toXlsx(toTable(versions, [response], true, null));
    expect(file.subarray(0, 2).toString()).toBe('PK');
  });
});
