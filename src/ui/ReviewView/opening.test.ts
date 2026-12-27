import { expect, test } from 'vitest';

import type { ReviewFile } from '../../core/review.ts';
import { formatFiles, formatUnchanged } from './opening.ts';

type File = typeof ReviewFile.Type;

const file: File = {
  path: 'src/a.ts',
  status: 'M',
  first: 0,
  pages: [1],
  group: 'code',
  additions: 1,
  deletions: 0,
};

const marks = { viewed: [], parts: [], changed: [], queue: [], cleared: [] };

const format = (about: Partial<File>) => {
  const review = {
    id: 'review',
    folder: '/work',
    repository: '/work/.git',
    branch: 'topic',
    base: 'main',
    files: [{ ...file, ...about }],
  };

  return formatFiles(review, marks)[0];
};

test.for<[string, Partial<File>, string | undefined, string]>([
  ['nothing', {}, undefined, 'Modified'],
  [
    'hidden characters',
    { hiddenCharacters: true },
    'Has hidden characters',
    'Modified · Has hidden characters',
  ],
  [
    'all there is to say',
    {
      status: 'R',
      from: 'src/old.ts',
      hiddenCharacters: true,
      mode: '100644 → 100755',
      group: 'generated',
      reason: 'lock file',
    },
    'Has hidden characters · from src/old.ts · 100644 → 100755 · Starts closed: lock file',
    'Renamed from src/old.ts · Has hidden characters · 100644 → 100755 · Starts closed: lock file',
  ],
  [
    'a deletion without red lines',
    { status: 'D', additions: 0, deletions: 0 },
    'Deleted',
    'Deleted',
  ],
  [
    'no deletion that its lines show',
    { status: 'D', additions: 0, deletions: 4 },
    undefined,
    'Deleted',
  ],
  [
    'an old name',
    { status: 'R', from: 'src/old.ts' },
    'from src/old.ts',
    'Renamed from src/old.ts',
  ],
  [
    'an old name with hidden characters',
    { status: 'R', from: 'src/a\u202Egnp.ts' },
    'from src/a\uFFFDgnp.ts',
    'Renamed from src/a\uFFFDgnp.ts',
  ],
])('a file header notes %s', ([, about, note, label]) => {
  const shown = format(about);

  expect({ note: shown?.note, label: shown?.label }).toEqual({ note, label });
});

test('a name with hidden characters shows signs for them, and stays exact below', () => {
  const path = 'src/photo\u202Egnp.ts';
  const shownPath = 'src/photo\uFFFDgnp.ts';

  expect(format({ path })).toMatchObject({ path, shownPath });
  expect(formatUnchanged({ ...file, path })).toMatchObject({ path, shownPath });
  expect(format({})).not.toHaveProperty('shownPath');
});
