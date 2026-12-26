import { expect, test } from 'vitest';

import { summarize } from './summary.ts';

const added = 'diff --git a/a b/a\nnew file mode 100644\nindex 0000000..e69de29\n';
const deleted = 'diff --git a/a b/a\ndeleted file mode 100644\nindex e69de29..0000000\n';
const renamed = 'diff --git a/a b/b\nsimilarity index 100%\nrename from a\nrename to b\n';
const mode = 'diff --git a/a b/b\nold mode 100644\nnew mode 100755\nsimilarity index 100%\n';
const nested = 'diff --git a/a/ b/a/\nThis folder is a separate Git checkout.\n';
const binary = 'index 0000000..1234567\nBinary files /dev/null and b/a differ\n';
const binaryMode = 'old mode 100644\nnew mode 100755\nBinary files a/a and b/a differ\n';
const unreadable = 'diff --git a/a b/a\nThis file cannot be read.\n';
const unchangedEmpty = 'diff --git a/a b/a\nThis file is empty.\n';
const unchanged = 'diff --git a/a b/a\nThis file did not change.\n';

test.for([
  ['an added empty file', added, 'Empty file'],
  ['a deleted empty file', deleted, 'Empty file'],
  ['a file that cannot be read', unreadable, 'This file cannot be read.'],
  ['an unchanged empty file', unchangedEmpty, 'This file is empty.'],
  ['a file that nobody edited', unchanged, 'This file did not change.'],
  ['a rename', renamed, 'Renamed without changes'],
  ['an added binary file', binary, 'Binary file added'],
  ['a deleted binary file', 'Binary files a/a and /dev/null differ\n', 'Binary file deleted'],
  ['a changed binary file', 'Binary files a/a and b/a differ\n', 'Binary file changed'],
  ['a folder that is a separate checkout', nested, 'This folder is a separate Git checkout.'],
] as const)('%s without lines says so', ([, text, words]) => {
  expect(summarize(text)).toBe(words);
});

test('a rename that also changes the mode keeps what Git says', () => {
  expect(summarize(mode)).toContain('new mode 100755');
});

test('a binary file that also changes the mode says both', () => {
  expect(summarize(binaryMode)).toBe('Binary file changed  ·  old mode 100644  ·  new mode 100755');
});
