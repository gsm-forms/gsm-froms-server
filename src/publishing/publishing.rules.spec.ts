import {
  assertAnonymityKept,
  effectiveStatus,
  transition,
} from './publishing.rules.js';
import { audiencePreviewSchema } from './publishing.schema.js';

const now = new Date('2027-01-01T00:00:00Z');
const past = new Date('2026-12-01T00:00:00Z');
const later = new Date('2027-02-01T00:00:00Z');
const draft = {
  status: 'DRAFT' as const,
  openAt: null,
  closeAt: null,
  editUntil: null,
};

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { getResponse(): { code: string } }).getResponse().code;
  }
  return null;
};

describe('transition', () => {
  it('PUBLISH opens now, SCHEDULE needs a future time', () => {
    expect(transition(draft, 'PUBLISH', undefined, now)).toEqual({
      status: 'PUBLISHED',
      openAt: now,
    });
    expect(transition(draft, 'SCHEDULE', later, now)).toEqual({
      status: 'SCHEDULED',
      openAt: later,
    });
    for (const at of [undefined, past]) {
      expect(codeOf(() => transition(draft, 'SCHEDULE', at, now))).toBe(
        'INVALID_PERIOD',
      );
    }
  });

  it('rejects moves the current status does not allow', () => {
    expect(codeOf(() => transition(draft, 'PAUSE', undefined, now))).toBe(
      'INVALID_TRANSITION',
    );
    // 마감 시각이 지난 일시정지 폼은 이미 마감이라 재개할 수 없다
    const expired = { ...draft, status: 'PAUSED' as const, closeAt: past };
    expect(codeOf(() => transition(expired, 'RESUME', undefined, now))).toBe(
      'INVALID_TRANSITION',
    );
  });

  it('RESUME before the open time waits for it again', () => {
    const paused = { ...draft, status: 'PAUSED' as const };
    expect(
      transition({ ...paused, openAt: later }, 'RESUME', undefined, now),
    ).toEqual({ status: 'SCHEDULED', openAt: later });
    expect(
      transition({ ...paused, openAt: past }, 'RESUME', undefined, now),
    ).toEqual({ status: 'PUBLISHED', openAt: past });
  });

  it('rejects publishing with a close time that already passed', () => {
    const form = { ...draft, closeAt: past };
    expect(codeOf(() => transition(form, 'PUBLISH', undefined, now))).toBe(
      'INVALID_PERIOD',
    );
  });
});

describe('effectiveStatus', () => {
  it('applies the schedule before the job has run', () => {
    const form = { status: 'SCHEDULED' as const, openAt: past, closeAt: later };
    expect(effectiveStatus(form, now)).toBe('PUBLISHED');
    expect(effectiveStatus({ ...form, closeAt: now }, now)).toBe('CLOSED');
  });
});

describe('assertAnonymityKept', () => {
  it('blocks lowering anonymity only after publishing', () => {
    expect(
      codeOf(() => assertAnonymityKept('UNLINKED', 'NAMED', true, false)),
    ).toBe('ANONYMITY_LOCKED');
    assertAnonymityKept('UNLINKED', 'NAMED', false, false);
    assertAnonymityKept('NAMED', 'UNLINKED', true, false);
    expect(
      codeOf(() => assertAnonymityKept('NAMED', 'UNLINKED', true, true)),
    ).toBe('ANONYMITY_LOCKED');
  });
});

describe('audiencePreviewSchema', () => {
  it('reads lists from the query string', () => {
    expect(
      audiencePreviewSchema.parse({ type: 'CLASS', classes: '1-2,3-4' }),
    ).toEqual({
      type: 'CLASS',
      classes: [
        { grade: 1, classNum: 2 },
        { grade: 3, classNum: 4 },
      ],
    });
    expect(
      audiencePreviewSchema.parse({ type: 'GRADE', grades: ['1', '2'] }),
    ).toEqual({ type: 'GRADE', grades: [1, 2] });
  });

  it('rejects a condition that does not match the type', () => {
    for (const query of [
      { type: 'ALL', grades: '1' },
      { type: 'CLASS', classes: '1-2-3' },
      { type: 'GRADE' },
    ]) {
      expect(audiencePreviewSchema.safeParse(query).success).toBe(false);
    }
  });
});
