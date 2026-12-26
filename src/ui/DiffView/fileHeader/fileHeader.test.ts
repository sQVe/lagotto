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

test.for([
  ['src/odd\nname.ts', { folder: 'src/', name: 'odd name.ts' }],
  ['odd\r\nfolder/two  spaces.ts', { folder: 'odd folder/', name: 'two  spaces.ts' }],
] as const)('a file header shows %j on one line', ([path, shown]) => {
  expect(splitPath(path)).toEqual(shown);
});
