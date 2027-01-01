import writeXlsxFile from 'write-excel-file/node';
import { fileUrl } from '../files/file-url.js';
import { KST } from '../config/kst.js';
import type { VersionContent } from '../publishing/form-version.entity.js';
import type { Answer } from '../responses/form-response.entity.js';

type Question = VersionContent['questions'][number];
export type Cell = string | number;
type ExportRow = {
  version: number;
  answers: Answer[];
  submittedAt: Date;
  respondent?: { name: string | null; studentNumber: number | null } | null;
};

function cellText(
  q: Question,
  value: Answer['value'],
  fileText: (id: string) => string,
): Cell {
  if (typeof value === 'number') return value;
  if (q.type === 'FILE') return (value as string[]).map(fileText).join(', ');
  const label = new Map(q.options.map((o) => [o.id, o.label]));
  const text = (v: string) => label.get(v) ?? v;
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) {
    return value.map(text).join(q.type === 'RANKING' ? ' > ' : ', ');
  }
  return q.rows
    .filter((r) => value[r.id] !== undefined)
    .map((r) => `${r.label}: ${text(value[r.id])}`)
    .join('; ');
}

/** 첫 줄이 머리글인 표. 열은 모든 버전의 질문이고, 답의 라벨은 응답한 버전의 것을 쓴다 */
export function toTable(
  versions: { version: number; content: VersionContent }[],
  responses: ExportRow[],
  named: boolean,
  columns: number[] | null,
  files: { id: string; name: string }[] = [],
): Cell[][] {
  const fileNames = new Map(files.map((f) => [f.id, f.name]));
  // 익명 폼은 원래 이름을 가리는 대신, 어느 파일인지 찾을 수 있게 내려받기 주소를 쓴다
  const fileText = (id: string) =>
    named ? (fileNames.get(id) ?? id) : fileUrl(id);
  const titles = new Map<number, string>();
  for (const v of [...versions].sort((a, b) => b.version - a.version)) {
    for (const q of v.content.questions) {
      if (!titles.has(q.id)) titles.set(q.id, q.title);
    }
  }
  const ids = [...titles.keys()].filter(
    (id) => !columns || columns.includes(id),
  );
  const questions = new Map(
    versions.map((v) => [
      v.version,
      new Map(v.content.questions.map((q) => [q.id, q])),
    ]),
  );
  const kst = (at: Date) =>
    new Date(at.getTime() + KST).toISOString().slice(0, 19).replace('T', ' ');
  return [
    [
      '제출 시각(KST)',
      ...(named ? ['이름', '학번'] : []),
      ...ids.map((id) => titles.get(id)!),
    ],
    ...responses.map((r) => {
      const given = new Map(r.answers.map((a) => [a.questionId, a.value]));
      return [
        kst(r.submittedAt),
        ...(named
          ? [r.respondent?.name ?? '', r.respondent?.studentNumber ?? '']
          : []),
        ...ids.map((id) => {
          const value = given.get(id);
          return value === undefined
            ? ''
            : cellText(questions.get(r.version)!.get(id)!, value, fileText);
        }),
      ];
    }),
  ];
}

/** 스프레드시트가 수식으로 읽는 글자로 시작하면 앞에 '를 붙인다 (CSV 수식 주입 방지) */
const csvCell = (v: Cell) => {
  if (typeof v === 'number') return String(v);
  const safe = /^[=+\-@\t\r\n＝＋－＠]/.test(v) ? `'${v}` : v;
  return `"${safe.replaceAll('"', '""')}"`;
};

// BOM이 있어야 Excel이 한글을 UTF-8로 읽는다
export const toCsv = (table: Cell[][]) =>
  Buffer.from(
    '\uFEFF' + table.map((r) => r.map(csvCell).join(',') + '\r\n').join(''),
  );

// 글자는 문자열 셀이라 수식으로 실행되지 않는다. XML에 못 넣는 제어 문자는 파일이 깨지므로 뺀다
export const toXlsx = (table: Cell[][]) =>
  writeXlsxFile(
    table.map((row) =>
      row.map((v) =>
        typeof v === 'number'
          ? { value: v, type: Number }
          : {
              // oxlint-disable-next-line no-control-regex
              value: v.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g, ''),
              type: String,
            },
      ),
    ),
  ).toBuffer();
