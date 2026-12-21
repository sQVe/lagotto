import { Buffer } from 'node:buffer';

import { test, expect } from 'vitest';

import { indexPatch } from './pages.ts';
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
