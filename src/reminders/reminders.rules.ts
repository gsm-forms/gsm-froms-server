// 한국은 서머타임이 없어 UTC+9로 고정이다
const KST = 9 * 3_600_000;

/** 제안하는 예약 시각: 마감 전날 18:00 KST */
export function suggestedSendAt(closeAt: Date | null): Date | null {
  if (!closeAt) return null;
  const day = new Date(closeAt.getTime() + KST);
  return new Date(
    Date.UTC(
      day.getUTCFullYear(),
      day.getUTCMonth(),
      day.getUTCDate() - 1,
      18,
    ) - KST,
  );
}

/** DM에는 폼 제목, 발행자, 마감, 직접 링크만 담는다 */
export function reminderMessage(
  title: string,
  publisher: string | null,
  closeAt: Date | null,
  url: string,
): string {
  const deadline = closeAt
    ? new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul',
        dateStyle: 'long',
        timeStyle: 'short',
      }).format(closeAt)
    : '없음';
  return [
    `아직 제출하지 않은 폼이 있어요: ${title}`,
    publisher && `발행자: ${publisher}`,
    `마감: ${deadline}`,
    url,
  ]
    .filter(Boolean)
    .join('\n');
}
