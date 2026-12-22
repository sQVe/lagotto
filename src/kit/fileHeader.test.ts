import { expect, test } from 'vitest';

import { countLines } from './fileHeader.ts';

test.for([
  [{ additions: 12, deletions: 1 }, ['+12', '−1'], ['12 lines added', '1 line removed']],
  [{ additions: 0, deletions: 3 }, ['−3'], ['3 lines removed']],
  [{ additions: 0, deletions: 0 }, [], []],
] as const)('a file header says how much its file changed', ([lines, texts, titles]) => {
  const counts = countLines(lines);

  expect(counts.map(({ text }) => text)).toEqual(texts);
  expect(counts.map(({ title }) => title)).toEqual(titles);
});
