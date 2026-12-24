import { canHandle } from './reports.rules.js';

describe('canHandle', () => {
  it.each([
    ['PENDING', 'SUSPEND_FORM', true],
    ['PENDING', 'DISMISS', true],
    ['SUSPENDED', 'SUSPEND_FORM', false],
    ['SUSPENDED', 'DISMISS', true],
    ['DISMISSED', 'SUSPEND_FORM', false],
    ['DISMISSED', 'DISMISS', false],
  ] as const)('%s 신고에 %s → %s', (status, action, expected) => {
    expect(canHandle(status, action)).toBe(expected);
  });
});
