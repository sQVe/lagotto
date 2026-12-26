import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import type { LineRange } from '../../lineRanges.ts';
import { addCommented } from './commented.ts';

const head = 'diff --git a/a b/a\n--- a/a\n+++ b/a\n';

const numbered = (count: number, changes: Record<number, string> = {}) =>
  Array.from({ length: count }, (_, index) => changes[index + 1] ?? `${index + 1}\n`).join('');

const context = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => ` ${from + index}\n`).join('');

const cases: readonly [
  name: string,
  given: { hunks: string; content: string; lines: LineRange[] },
  expected: string,
][] = [
  [
    'before the first hunk',
    {
      hunks: '@@ -20 +20 @@ fn\n-20\n+x\n',
      content: numbered(30, { 20: 'x\n' }),
      lines: [[5, 6]],
    },
    `@@ -2,8 +2,8 @@\n${context(2, 9)}@@ -20,1 +20,1 @@ fn\n-20\n+x\n`,
  ],
  [
    'below lines that were only added',
    { hunks: '@@ -4,0 +5,2 @@\n+x\n+y\n', content: numbered(30), lines: [[20, 20]] },
    `@@ -4,0 +5,2 @@\n+x\n+y\n@@ -15,7 +17,7 @@\n${context(17, 23)}`,
  ],
  [
    'below lines that were only removed',
    { hunks: '@@ -5,2 +4,0 @@\n-x\n-y\n', content: numbered(30), lines: [[20, 20]] },
    `@@ -5,2 +4,0 @@\n-x\n-y\n@@ -19,7 +17,7 @@\n${context(17, 23)}`,
  ],
  [
    'around an edit, as one hunk',
    {
      hunks: '@@ -10 +10 @@\n-10\n+x\n',
      content: numbered(30, { 10: 'x\n' }),
      lines: [[9, 11]],
    },
    `@@ -6,9 +6,9 @@\n${context(6, 9)}-10\n+x\n${context(11, 14)}`,
  ],
  [
    'on the last line, which has no newline',
    { hunks: '', content: numbered(5, { 5: '5' }), lines: [[5, 5]] },
    `@@ -2,4 +2,4 @@\n${context(2, 5)}\\ No newline at end of file\n`,
  ],
  [
    'on lines that the file does not have',
    { hunks: '', content: numbered(5), lines: [[5, 6]] },
    '',
  ],
];

test.for(cases)('adds the lines of a comment %s', ([, { hunks, content, lines }, expected]) => {
  const added = addCommented(Buffer.from(head + hunks), { lines, content: Buffer.from(content) });

  expect(added.toString()).toBe(head + expected);
});
