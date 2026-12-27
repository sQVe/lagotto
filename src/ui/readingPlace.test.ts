import { expect, test } from 'vitest';

import { classify } from '../core/fileGroups.ts';
import { fileAt } from './readingPlace.ts';

const modified = (path: string) => ({ path, status: 'M', group: classify(path).group });
const files = ['src/a.ts', 'src/c.ts', 'src/e.ts'].map(modified);
const left = { files: [modified('src/c.ts'), modified('src/e.ts')], index: 0 };

test.for([
  ['the file at the top', left, files, [0, 1, 2], 1],
  ['the current file, when another one is at the top', { ...left, picked: 1 }, files, [0, 1, 2], 2],
  [
    'a file under its new name',
    left,
    [modified('src/a.ts'), { ...modified('src/z.ts'), from: 'src/c.ts', status: 'R' }],
    [0, 1],
    1,
  ],
  [
    'the next file, when it is gone',
    { ...left, files: [modified('src/b.ts')] },
    files,
    [0, 1, 2],
    1,
  ],
  ['the one before, when it was the last', { ...left, picked: 1 }, files, [0, 1], 1],
  ['the next listed file, when it is not listed', left, files, [0, 2], 2],
  ['nothing without files', left, [], [], undefined],
] as const)('goes back to %s', ([, place, now, listed, expected]) => {
  expect(fileAt(place, now, listed, 'folder')).toBe(expected);
});

test('goes to the next file of the list by kind, when that is how it is sorted', () => {
  const marked = { ...modified('src/b2.ts'), group: 'generated' as const };
  const now = [...['src/a.ts', 'web/x.ts', 'tests/b.test.ts'].map(modified), marked];
  const gone = { files: [modified('src/b.ts')], index: 0 };

  expect(fileAt(gone, now, [0, 1, 2, 3], 'kind')).toBe(1);
});

test('goes to the next file of the same kind, when the one that the reader left is not listed', () => {
  const marked = { ...modified('src/b.ts'), group: 'generated' as const };
  const now = [marked, ...['src/a.ts', 'src/c.ts', 'other.lock'].map(modified)];
  const generated = { ...modified('src/d.ts'), group: 'generated' as const };
  const hidden = { files: [modified('src/b.ts')], index: 0 };

  expect(fileAt(hidden, [...now, generated], [1, 2, 4], 'kind')).toBe(4);
});
