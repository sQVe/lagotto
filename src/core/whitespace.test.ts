import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { changesWhitespace, hidesWhitespace, isOnlyWhitespace } from './whitespace.ts';

test.for([
  ['src/retry.ts', true],
  ['Main.JAVA', true],
  ['package.json', true],
  ['tool.py', false],
  ['deploy.yaml', false],
  ['Makefile', false],
  ['README.md', false],
  ['Main.hs', false],
  ['Page.fs', false],
  ['page.sass', false],
  ['page.pug', false],
  ['icon.svg', false],
  ['page.css', false],
  ['build.sh', false],
  ['LICENSE', false],
  ['notes.unknown', false],
] as const)('%s can hide whitespace: %s', ([path, hides]) => {
  expect(hidesWhitespace(path)).toBe(hides);
});

const patch = (body: string) =>
  Buffer.from('diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n' + body);

test.for([
  ['a new indentation', '@@ -1,2 +1,2 @@\n-a b\n+\ta  b\n c\n', true],
  ['Windows line endings', '@@ -1 +1 @@\n-a\n+a\r\n', true],
  ['no final newline', '@@ -1 +1 @@\n-a\n+a\n\\ No newline at end of file\n', true],
  ['lines that match in another order', '@@ -1,2 +1,2 @@\n-  }\n }\n+ }\n', true],
  ['a moved line', '@@ -1,2 +1,2 @@\n-a\n b\n+a\n', false],
  ['an added blank line', '@@ -1 +1,2 @@\n a\n+\n', false],
  ['a changed word', '@@ -1 +1 @@\n-a\n+b\n', false],
  ['a second part that changed', '@@ -1 +1 @@\n-a\n+ a\n@@ -9 +9 @@\n-a\n+b\n', false],
  ['no lines', '', false],
] as const)('a patch with %s changes only whitespace: %s', ([, body, only]) => {
  expect(isOnlyWhitespace(patch(body))).toBe(only);
});

test.for([
  ['a new indentation', '@@ -1,2 +1,2 @@\n-a\n-b\n+  a\n+c\n', true],
  ['a line that is also kept as it was', '@@ -1 +1,2 @@\n-a\n+a\n+  a\n', true],
  ['a new line before the old one', '@@ -1 +1 @@\n+  a\n@@ -9 +9 @@\n-a\n', true],
  ['no final newline', '@@ -1 +1,2 @@\n-a\n\\ No newline at end of file\n+a\n+b\n', true],
  ['lines in another order', '@@ -1,4 +1,4 @@\n+b\n a\n-a\n b\n-b\n+a\n', false],
  ['one of two like lines', '@@ -1,2 +1 @@\n-  a\n-a\n+a\n', true],
  ['two new lines that are alike', '@@ -1 +1,2 @@\n+a\n+  a\n', false],
] as const)('a patch with %s changes the whitespace of a line: %s', ([, body, changes]) => {
  expect(changesWhitespace(patch(body))).toBe(changes);
});
