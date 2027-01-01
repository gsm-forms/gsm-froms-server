import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';

const MiB = 1024 * 1024;
export const MAX_FILE_BYTES = 20 * MiB;
export const MAX_FORM_BYTES = 2 * 1024 * MiB;
// 서버 디스크(여유 32GB)에 업로드가 백업까지 3벌 생겨도 DB가 멈추지 않게 하는 값
export const MAX_TOTAL_BYTES = 8 * 1024 * MiB;
// 한 사람이 폼 용량을 혼자 채우지 못하게 하는, 제출 전 응답 파일 합계의 하한과 상한
export const MIN_UPLOADER_BYTES = 50 * MiB;
export const MAX_UPLOADER_BYTES = 100 * MiB;
// 동시에 받는 업로드 수. 임시 디스크를 MAX_CONCURRENT_UPLOADS × MAX_FILE_BYTES(약 4GB)로 묶고, 한 사람이 자리를 다 차지하지 못하게 한다. 전교생이 함께 올려도 걸리지 않게 잡았다
export const MAX_CONCURRENT_UPLOADS = 200;
export const MAX_USER_UPLOADS = 10;
// 질문에 maxFiles가 없을 때
export const DEFAULT_MAX_FILES = 1;

// 질문에 extensions가 없을 때 받는 형식. 악성 검사가 없어 실행 파일·HTML·SVG는 뺀다
const DEFAULT_EXTENSIONS =
  'jpg jpeg png gif webp heic pdf txt csv zip doc docx xls xlsx ppt pptx hwp hwpx'.split(
    ' ',
  );

export const notAllowed = (message: string) =>
  new BadRequestException({ code: 'FILE_NOT_ALLOWED', message });
export const tooLarge = (message: string) =>
  new PayloadTooLargeException({ code: 'FILE_TOO_LARGE', message });

const extensionOf = (name: string) =>
  name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';

/** 익명 폼의 관리자에게 보일 이름. 원래 이름에 학번·이름이 들어 있을 수 있어 확장자만 남긴다 */
export const anonymousName = (name: string) => `file.${extensionOf(name)}`;

/** 화면에 보일 파일 이름. 컬럼 길이를 넘으면 확장자가 남게 앞을 자른다 */
export const cleanName = (name: string) => name.trim().slice(-255) || 'file';

export function checkResponseFile(
  { name, size }: { name: string; size: number },
  validation: Record<string, unknown> | null,
) {
  const { maxSizeMb, extensions } = (validation ?? {}) as {
    maxSizeMb?: number;
    extensions?: string[];
  };
  const allowed = extensions?.length
    ? extensions.map((e) => e.replace(/^\./, '').toLowerCase()).filter(Boolean)
    : DEFAULT_EXTENSIONS;
  if (!size || !allowed.includes(extensionOf(name))) {
    throw notAllowed(
      `올릴 수 없는 파일입니다 (허용: ${allowed.join(', ')}, 빈 파일 제외)`,
    );
  }
  if (maxSizeMb && size > maxSizeMb * MiB) {
    throw tooLarge(`파일은 ${maxSizeMb}MB까지 올릴 수 있습니다`);
  }
}

/** 질문 설정대로 모두 올릴 수 있는 만큼 늘리되 상한은 넘지 않는 1인 한도 */
export function uploaderLimit(
  questions: { type: string; validation: Record<string, unknown> | null }[],
) {
  let needed = 0;
  for (const { type, validation } of questions) {
    if (type !== 'FILE') continue;
    const { maxFiles = DEFAULT_MAX_FILES, maxSizeMb } = (validation ?? {}) as {
      maxFiles?: number;
      maxSizeMb?: number;
    };
    needed += maxFiles * (maxSizeMb ? maxSizeMb * MiB : MAX_FILE_BYTES);
  }
  return Math.min(Math.max(needed, MIN_UPLOADER_BYTES), MAX_UPLOADER_BYTES);
}

/** 표지로 받는 이미지면 내용(앞부분 바이트)으로 알아낸 Content-Type, 아니면 null. SVG는 받지 않는다 */
export function imageType(bytes: Buffer): string | null {
  const head = bytes.toString('latin1', 0, 12);
  if (head.startsWith('\xFF\xD8\xFF')) return 'image/jpeg';
  if (head.startsWith('\x89PNG\r\n\x1A\n')) return 'image/png';
  if (/^GIF8[79]a/.test(head)) return 'image/gif';
  if (/^RIFF[\s\S]{4}WEBP/.test(head)) return 'image/webp';
  return null;
}
