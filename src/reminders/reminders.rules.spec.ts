import { describe, expect, it } from 'vitest';
import { reminderMessage, suggestedSendAt } from './reminders.rules.js';

describe('suggestedSendAt', () => {
  it('마감 전날 18:00 KST (UTC 날짜가 달라도 KST 날짜 기준)', () => {
    // 2027-01-10 00:30 KST
    expect(suggestedSendAt(new Date('2027-01-09T15:30:00Z'))).toEqual(
      new Date('2027-01-09T09:00:00Z'),
    );
    expect(suggestedSendAt(null)).toBeNull();
  });
});

describe('reminderMessage', () => {
  it('제목, 발행자, 마감, 링크만 담는다', () => {
    const lines = reminderMessage(
      '설문',
      null,
      new Date('2027-01-09T09:00:00Z'),
      'https://x/forms/1/respond',
    ).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('2027년 1월 9일');
    expect(lines[2]).toBe('https://x/forms/1/respond');
  });
});
