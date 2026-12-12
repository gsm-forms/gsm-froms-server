import { etag, parseIfMatch } from './etag.js';

describe('parseIfMatch', () => {
  it.each<[string | undefined, number | null]>([
    [etag(3), 3],
    ['W/"3"', null],
    [' "12" ', 12],
    [undefined, null],
    ['', null],
    ['3', null],
    ['*', null],
    ['"abc"', null],
  ])('%s → %s', (header, revision) => {
    expect(parseIfMatch(header)).toBe(revision);
  });
});
