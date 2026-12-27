import { expect, test } from 'vitest';

import { countLines, describeWhole, splitPath } from './fileHeader.ts';

test.for([
  [{ additions: 12, deletions: 1 }, ['+12', '−1'], ['12 lines added', '1 line removed']],
  [{ additions: 0, deletions: 3 }, ['−3'], ['3 lines removed']],
  [{ additions: 0, deletions: 0 }, [], []],
] as const)('a file header says how much its file changed', ([lines, texts, spoken]) => {
  const counts = countLines(lines);

  expect(counts.map(({ text }) => text)).toEqual(texts);
  expect(counts.map(({ words }) => words)).toEqual(spoken);
});

test.for([
  [undefined, false, undefined],
  ['same', false, 'Same as in the whole branch'],
  ['none', false, 'Not in the whole branch'],
  [{ additions: 45, deletions: 23, isEdited: true }, true, 'Whole branch +45 −23'],
  [
    { additions: 5, deletions: 0, isEdited: true, quiet: { additions: 1, deletions: 0 } },
    false,
    'Whole branch +5',
  ],
  [
    { additions: 5, deletions: 0, isEdited: true, quiet: { additions: 1, deletions: 0 } },
    true,
    'Whole branch +1',
  ],
  [
    { additions: 5, deletions: 5, isEdited: true, quiet: { additions: 0, deletions: 0 } },
    true,
    'Whole branch only whitespace',
  ],
  [{ additions: 0, deletions: 0, isEdited: true }, false, undefined],
  [{ additions: 0, deletions: 0, isEdited: false }, false, 'No new edits'],
  [{ additions: 2, deletions: 1, isEdited: false }, false, 'No new edits · Whole branch +2 −1'],
] as const)('a file header compares %j with the whole branch', ([inWhole, hides, text]) => {
  expect(describeWhole(inWhole, hides)?.text).toBe(text);
});

test.for([
  ['src/kit/fileHeader.ts', 'src/kit/', 'fileHeader.ts'],
  ['README.md', '', 'README.md'],
] as const)('a file header sets the folder of %s apart from its name', ([path, folder, name]) => {
  expect(splitPath(path)).toEqual({ folder, name });
});

test('a file whose name has line breaks takes one line in its header', () => {
  const shown = { folder: 'odd folder/', name: 'two lines.ts' };

  expect(splitPath('odd\nfolder/two\nlines.ts')).toEqual(shown);
});
