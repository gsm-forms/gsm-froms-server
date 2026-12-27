import {
  anonymousName,
  checkResponseFile,
  cleanName,
  imageType,
  uploaderLimit,
} from './files.rules.js';

describe('파일 규칙', () => {
  it('질문의 확장자·크기 제한을 지키고, 없으면 기본 형식만 받는다', () => {
    const file = (name: string, size = 10) => ({ name, size });
    expect(() => checkResponseFile(file('a.PDF'), null)).not.toThrow();
    for (const bad of ['a.exe', 'a.html', 'pdf', 'a.pdf.svg']) {
      expect(() => checkResponseFile(file(bad), null)).toThrow();
    }
    expect(() => checkResponseFile(file('a.pdf', 0), null)).toThrow();
    const rule = { extensions: ['.Hwp'], maxSizeMb: 1 };
    expect(() => checkResponseFile(file('a.hwp'), rule)).not.toThrow();
    expect(() => checkResponseFile(file('a.pdf'), rule)).toThrow();
    expect(() => checkResponseFile(file('a.hwp', 1024 * 1025), rule)).toThrow();
  });

  it('1인 한도는 파일 질문 설정만큼 늘고 50~100MB를 벗어나지 않는다', () => {
    const limit = (...validations: (Record<string, unknown> | null)[]) =>
      uploaderLimit(
        validations.map((validation) => ({ type: 'FILE', validation })),
      ) /
      (1024 * 1024);
    expect(limit(null)).toBe(50);
    expect(limit(null, null, null)).toBe(60);
    expect(limit({ maxFiles: 3, maxSizeMb: 18 }, { maxSizeMb: 10 })).toBe(64);
    expect(limit({ maxFiles: 10 })).toBe(100);
  });

  it('표지는 내용이 이미지일 때만 받는다', () => {
    const of = (s: string) => imageType(Buffer.from(s, 'latin1'));
    expect(of('\x89PNG\r\n\x1A\n....')).toBe('image/png');
    expect(of('\xFF\xD8\xFF\xE0')).toBe('image/jpeg');
    expect(of('RIFF\x00\x00\x00\x00WEBPVP8 ')).toBe('image/webp');
    expect(of('<svg onload=alert(1)>')).toBeNull();
  });

  it('익명 폼에 보일 이름은 확장자만 남긴다', () => {
    expect(anonymousName('1201.홍길동.PDF')).toBe('file.pdf');
  });

  it('긴 이름은 확장자를 남긴다', () => {
    const name = cleanName(`${'가'.repeat(300)}.pdf`);
    expect(name).toHaveLength(255);
    expect(name.endsWith('.pdf')).toBe(true);
  });
});
