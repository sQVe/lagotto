import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import { hasChangedWords, isAllChanged } from './hasChangedWords.ts';

const header = 'diff --git a/file.ts b/file.ts\n';

test.each([
  ['a changed file', '--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n-old\n+new\n', true],
  [
    'a new file',
    'new file mode 100644\n--- /dev/null\n+++ b/file.ts\n@@ -0,0 +1 @@\n+new\n',
    false,
  ],
  [
    'a removed file',
    'deleted file mode 100644\n--- a/file.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-old\n',
    false,
  ],
  ['unchanged lines', '--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n same\n', false],
])('decides whether %s gets marks', (_name, patch, marked) => {
  const [diff] = parsePatchFiles(header + patch).flatMap(({ files }) => files);

  expect(diff && hasChangedWords(diff)).toBe(marked);
});

test.for([
  ['a new line', 'const stop = 1;', [[0, 15]], true],
  ['a new line whose last sign is also on another line', '  const stop = 1;', [[0, 16]], true],
  ['a line with one other word', 'const limit = 256;', [[14, 17]], false],
  [
    'a line with words left between its changes',
    'min(count, limit)',
    [
      [0, 4],
      [9, 17],
    ],
    false,
  ],
  [
    'a line with only signs left between its changes',
    'one(two)',
    [
      [0, 3],
      [4, 7],
    ],
    true,
  ],
  ['a line of only signs, where one is new', '}),', [[2, 3]], false],
  ['a new line of only signs', '});', [[0, 3]], true],
  ['a blank line with one more tab', '\t\t', [[1, 2]], false],
  ['a new blank line of spaces', '  ', [[0, 2]], true],
] as const)('%s counts as changed as a whole, or not', ([, text, parts, isAll]) => {
  const own = parts.map(([start, end]) => ({ start, end }));

  expect(isAllChanged(text, own)).toBe(isAll);
});
