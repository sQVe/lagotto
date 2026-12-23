import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { piecesOf } from './newFile.ts';

const build = (old: string, body: string) => {
  const lines = old.match(/[^\n]*\n|[^\n]+$/gu) ?? [];
  const patch = Buffer.from('diff --git a/a b/a\n--- a/a\n+++ b/a\n' + body);

  return piecesOf(patch, lines.length)
    .map((piece) =>
      'bytes' in piece
        ? piece.bytes.toString('utf8')
        : lines.slice(piece.from - 1, piece.to - 1).join(''),
    )
    .join('');
};

test.for([
  ['a replaced line', 'a\nb\nc\nd\n', '@@ -2 +2 @@\n-b\n+ é\n', 'a\n é\nc\nd\n'],
  ['lines added at the start', 'a\n', '@@ -0,0 +1,2 @@\n+x\n+y\n', 'x\ny\na\n'],
  ['lines only removed', 'a\nb\nc\n', '@@ -1,2 +0,0 @@\n-a\n-b\n', 'c\n'],
  [
    'two changes with context',
    'a\nb\nc\nd\ne\n',
    '@@ -1,2 +1,2 @@\n-a\n+A\n b\n@@ -4,2 +4,3 @@\n d\n+x\n e\n',
    'A\nb\nc\nd\nx\ne\n',
  ],
  [
    'a final newline that goes',
    'a\nb\n',
    '@@ -1,2 +1,2 @@\n a\n-b\n+b\n\\ No newline at end of file\n',
    'a\nb',
  ],
  [
    'a final newline that comes',
    'a\nb',
    '@@ -1,2 +1,2 @@\n a\n-b\n\\ No newline at end of file\n+b\n',
    'a\nb\n',
  ],
  [
    'no final newline on either side',
    'a\nb',
    '@@ -1,2 +1,2 @@\n-a\n+c\n b\n\\ No newline at end of file\n',
    'c\nb',
  ],
] as const)('builds a file with %s', ([, old, body, next]) => {
  expect(build(old, body)).toBe(next);
});
