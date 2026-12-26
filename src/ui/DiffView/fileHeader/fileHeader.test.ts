import { expect, test } from 'vitest';

import { countLines, splitPath } from './fileHeader.ts';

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
  ['src/kit/fileHeader.ts', 'src/kit/', 'fileHeader.ts'],
  ['README.md', '', 'README.md'],
] as const)('a file header sets the folder of %s apart from its name', ([path, folder, name]) => {
  expect(splitPath(path)).toEqual({ folder, name });
});

test('a file whose name has line breaks takes one line in its header', () => {
  const shown = { folder: 'odd folder/', name: 'two lines.ts' };

  expect(splitPath('odd\nfolder/two\nlines.ts')).toEqual(shown);
});
