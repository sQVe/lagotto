import { Buffer } from 'node:buffer';

import { test, expect } from 'vitest';

import { indexPatch, readNames } from './pages.ts';
import type { PatchIndex } from './pages.ts';

test('a replacement spanning many pages keeps the two columns aligned', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'example'], index.files, index.slices, 0);
  const old = Array.from({ length: 300 }, (_, i) => '-old ' + i + '\n').join('');
  const added = Array.from({ length: 300 }, (_, i) => '+new ' + i + '\n').join('');
  const data = Buffer.from('diff --git a/example b/example\n@@ -1,300 +1,300 @@\n' + old + added);

  for (const byte of data) {
    parser.push(Buffer.from([byte]));
  }

  parser.finish();
  expect(index.files[0]?.pages).toEqual([96, 96, 96, 12]);
});

test('records hunk breaks separately from virtual page boundaries', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'example'], index.files, index.slices, 0);

  parser.push(
    Buffer.from(
      'diff --git a/example b/example\n@@ -1 +1 @@\n-a\n+b\n@@ -100 +100 @@\n-c\n+d\n\\ No newline at end of file\n',
    ),
  );

  parser.finish();
  expect(index.files[0]?.breaks).toEqual([1]);
});

test('keeps zero-length Git ranges anchored before the next line across pages', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'doc.md'], index.files, index.slices, 0);

  const data =
    'diff --git a/doc.md b/doc.md\n@@ -5,0 +6,97 @@\n' +
    '+x\n'.repeat(97) +
    '@@ -9 +105,0 @@\n-y\n';

  parser.push(Buffer.from(data));
  parser.finish();

  expect(index.slices.map((s) => [s.left, s.right])).toEqual([
    [5, 6],
    [5, 102],
    [9, 105],
  ]);
});

test('keeps the raw Git separator across empty chunks and split UTF-8 filenames', () => {
  const names: Uint8Array[] = [];
  const bytes = Buffer.from('M\0🦊.md\0');

  for (const byte of bytes) {
    expect(readNames(names, Buffer.from([byte]))).toBeUndefined();
  }

  expect(readNames(names, Buffer.alloc(0))).toBeUndefined();

  expect(readNames(names, Buffer.from('\0diff --git'))).toEqual({
    entries: ['M', '🦊.md'],
    patch: Buffer.from('diff --git'),
  });
});

test('anchors a deletion-only continuation after late additions on the previous page', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'example'], index.files, index.slices, 0);

  parser.push(
    Buffer.from('diff --git a/example b/example\n@@ -1,97 +1 @@\n' + '-a\n'.repeat(97) + '+b\n'),
  );

  parser.finish();
  expect(index.slices[1]?.right).toBe(1);
});
