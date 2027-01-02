import { Buffer } from 'node:buffer';

import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { test, expect } from 'vitest';

import { quoteName } from '../capture.ts';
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
  expect(index.files[0]).toMatchObject({ additions: 300, deletions: 300 });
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

const rowsOf = (body: string) => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'example'], index.files, index.slices, 0);

  parser.push(Buffer.from('diff --git a/example b/example\n@@ -1,9 +1,9 @@\n' + body));
  parser.finish();

  return index.files[0]?.pages;
};

test('counts one more row for a missing final newline, whichever side it is on', () => {
  const note = '\\ No newline at end of file\n';

  expect(rowsOf('-a\n+b\n')).toEqual([1]);
  expect(rowsOf(' a\n' + note)).toEqual([2]);
  expect(rowsOf('-a\n+b\n' + note)).toEqual([2]);
  expect(rowsOf('-a\n' + note + '+b\n+c\n')).toEqual([3]);
  expect(rowsOf('-a\n' + note + '+b\n' + note)).toEqual([2]);
  expect(rowsOf('-a\n' + note + '+b\n'.repeat(100))).toEqual([97, 4]);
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

test('indexes a long unterminated Markdown line with a split UTF-8 character', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'example.md'], index.files, index.slices, 0);
  const header = Buffer.from('diff --git a/example.md b/example.md\n@@ -0,0 +1 @@\n+');
  const chunk = Buffer.alloc(8192, 97);
  const emoji = Buffer.from('🦊');
  parser.push(header);

  for (let part = 0; part < 32; part++) {
    parser.push(chunk);
  }

  parser.push(emoji.subarray(0, 2));
  parser.push(emoji.subarray(2));
  const size = header.length + 32 * chunk.length + emoji.length;
  expect(parser.finish()).toBe(size);
  expect(index.files[0]?.markdown).toBe(true);
  expect(index.slices[0]?.spans).toEqual([{ offset: 0, size }]);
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
    bytes: ['M', '\xf0\x9f\xa6\x8a.md'],
    patch: Buffer.from('diff --git'),
  });
});

const pieces = ['a', '1', ' ', ' b/', '"', '\\', '\n', '\u007f', 'é', '🦊'] as const;
const name = Schema.Array(Schema.Literals(pieces));

const listedFile = Schema.Struct({
  from: name,
  path: name,
  isMoved: Schema.Boolean,
  hasPatch: Schema.Boolean,
});

it.effect.prop(
  'finds the file of each patch by its name, whichever listed files have no patch',
  [Schema.NonEmptyArray(listedFile)],
  ([made]) =>
    Effect.sync(() => {
      const all = made.map(({ isMoved, hasPatch, ...names }, index) => {
        const path = index + names.path.join('');
        const from = isMoved ? index + names.from.join('') : path;
        const status = ':100644 100644 ' + index + ' 0 ' + (isMoved ? 'R090' : 'M');

        return {
          file: { path, old: String(index) },
          fields: isMoved ? [status, from, path] : [status, path],
          patch: hasPatch ? `diff --git ${quoteName('a/' + from)} ${quoteName('b/' + path)}\n` : '',
        };
      });

      const list = all.flatMap(({ fields }) => fields).join('\0') + '\0\0';
      const patches = all.map(({ patch }) => patch).join('');
      const listed = readNames([], Buffer.from(list + patches));
      const index: PatchIndex = { files: [], slices: [] };
      const parser = indexPatch(listed, index.files, index.slices, 0);

      parser.push(listed?.patch ?? Buffer.of());
      parser.finish();

      const found = index.files.map(({ path, old }) => ({ path, old }));
      const expected = all.filter(({ patch }) => patch !== '').map(({ file }) => file);

      expect(found).toEqual(expected);
    }),
);

test('anchors a deletion-only continuation after late additions on the previous page', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'example'], index.files, index.slices, 0);

  parser.push(
    Buffer.from('diff --git a/example b/example\n@@ -1,97 +1 @@\n' + '-a\n'.repeat(97) + '+b\n'),
  );

  parser.finish();
  expect(index.slices[1]?.right).toBe(1);
});

test('offers a picture of an SVG and not a Markdown preview', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'icon.svg'], index.files, index.slices, 0);

  parser.push(
    Buffer.from('diff --git a/icon.svg b/icon.svg\n@@ -1 +1 @@\n-<svg/>\n+<svg id="a"/>\n'),
  );

  parser.finish();
  expect(index.files[0]).toMatchObject({ image: true });
  expect(index.files[0]?.markdown).toBeUndefined();
});

const indexed = (body: string, status = 'M') => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch([status, 'example'], index.files, index.slices, 0);
  const data = Buffer.from('diff --git a/example b/example\n' + body);

  parser.push(data);
  parser.finish();

  const file = index.files[0];

  const read = (page: number) =>
    index.slices[page]?.spans
      .map(({ offset, size }) => data.subarray(offset, offset + size).toString())
      .join('') ?? '';

  return { file, slices: index.slices, read };
};

test('a long rewrite in one column shows every removed line before the added ones', () => {
  const old = Array.from({ length: 100 }, (_, i) => '-old ' + i + '\n').join('');
  const added = Array.from({ length: 100 }, (_, i) => '+new ' + i + '\n').join('');
  const { file, slices, read } = indexed('@@ -1,100 +1,100 @@\n' + old + added);
  const unified = file?.unified;

  expect(file?.pages).toEqual([96, 4]);
  expect(unified?.pages).toEqual([96, 96, 8]);

  const first = unified?.first ?? 0;
  const lines = [0, 1, 2].map((part) => read(first + part)).join('');

  expect(lines.endsWith(old + added)).toBe(true);

  const ranges = slices.slice(first).map((s) => [s.left, s.deletions, s.right, s.additions]);

  expect(ranges).toEqual([
    [1, 96, 0, 0],
    [97, 4, 1, 92],
    [100, 0, 93, 8],
  ]);

  expect(unified?.starts).toEqual({
    split: [
      [1, 1],
      [97, 97],
    ],
    unified: [
      [1, 1],
      [97, 1],
      [101, 93],
    ],
  });
});

// Lines 21 to 170 go away, two lines stay, and 100 lines come in under them.
const moved =
  '@@ -18,158 +18,108 @@\n' +
  ' above\n'.repeat(3) +
  '-gone\n'.repeat(150) +
  ' kept\n'.repeat(2) +
  '+fresh\n'.repeat(100) +
  ' below\n'.repeat(3);

test('says where the pages start when no line replaces another', () => {
  const { file } = indexed(moved);

  expect(file).toMatchObject({ pages: [96, 96, 66] });
  expect(file).not.toHaveProperty('unified');

  expect(file?.pageStarts).toEqual([
    [18, 18],
    [114, 21],
    [173, 60],
  ]);
});

test('says nothing about pages whose rows already tell where they start', () => {
  const short = indexed('@@ -1 +1 @@\n-a\n+b\n@@ -100 +100 @@\n-c\n+d\n').file;
  const created = indexed('@@ -0,0 +1,200 @@\n' + '+new\n'.repeat(200), 'A').file;

  expect(short).not.toHaveProperty('pageStarts');
  expect(created).toMatchObject({ pages: [96, 96, 8] });
  expect(created).not.toHaveProperty('pageStarts');
});

test('leaves out where the pages start when a link takes the place of a file', () => {
  const removed = '@@ -1,200 +0,0 @@\n' + '-old\n'.repeat(200);
  const link = 'diff --git a/example b/example\n@@ -0,0 +1 @@\n+target\n';
  const { file } = indexed(removed + link, 'T');

  expect(file).toMatchObject({ pages: [96, 96, 8, 1] });
  // The link starts at old line 1 again, so a search for an old line would end there.
  expect(file).not.toHaveProperty('pageStarts');
});

test('keeps the hunks apart in one column', () => {
  const { file } = indexed('@@ -1 +1 @@\n-a\n+b\n@@ -100 +100 @@\n-c\n+d\n');

  expect(file?.unified).toMatchObject({ pages: [2, 2], breaks: [1] });
});

const unifiedRows = (body: string) => indexed('@@ -1,9 +1,9 @@\n' + body).file?.unified?.pages;

test('counts a row in one column for each missing final newline', () => {
  const note = '\\ No newline at end of file\n';

  expect(unifiedRows('-a\n' + note + '+b\n')).toEqual([3]);
  expect(unifiedRows('-a\n' + note + '+b\n' + note)).toEqual([4]);
  expect(unifiedRows('-a\n' + note + '+b\n'.repeat(100))).toEqual([97, 5]);
});

test('counts no row in one column for a new version that ends above removed lines', () => {
  const note = '\\ No newline at end of file\n';

  expect(unifiedRows(' a\n' + note + '-b\n')).toEqual([2]);
  expect(unifiedRows('-a\n+b\n c\n' + note + '-d\n' + note)).toEqual([5]);
  expect(unifiedRows('-a\n+b\n c\n' + note)).toEqual([4]);
  expect(unifiedRows('-a\n+b\n' + ' c\n'.repeat(94) + note + '-d\n')).toEqual([97, 1]);
});

test('keeps the heights of each hunk when both layouts have the same total', () => {
  const first = '@@ -1,4 +1,4 @@\n-a\n+b\n' + ' a\n'.repeat(3);
  const last = '@@ -20,4 +20,3 @@\n' + ' a\n'.repeat(3) + '\\ No newline at end of file\n-d\n';
  const { file } = indexed(first + last);

  expect(file?.pages).toEqual([4, 5]);
  expect(file?.unified?.pages).toEqual([5, 4]);
});

test('keeps the page boundary of each layout when the note offsets a replacement', () => {
  const body = '-a\n+b\n' + ' c\n'.repeat(96) + '\\ No newline at end of file\n-d\n';
  const { file } = indexed('@@ -1,98 +1,97 @@\n' + body);

  expect(file?.pages).toEqual([96, 3]);

  expect(file?.unified?.starts.unified).toEqual([
    [1, 1],
    [96, 96],
  ]);
});

test('lists pages once for a file that never replaces a line', () => {
  const { file, slices } = indexed(
    '@@ -1,2 +1,102 @@\n a\n' + '+b\n'.repeat(100) + ' c\n@@ -9,2 +109 @@\n d\n-e\n',
  );

  expect(file?.pages).toEqual([96, 6, 2]);
  expect(file?.unified).toBeUndefined();
  expect(slices).toHaveLength(3);
});

const patchOf = (patch: string, names = ['M', 'example']) => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(names, index.files, index.slices, 0);

  parser.push(Buffer.from('diff --git a/example b/example\n' + patch));
  parser.finish();

  return index.files[0];
};

const same = (count: number) => ' same\n'.repeat(count);

test('edits with at most three unchanged lines between them share a stop', () => {
  const file = patchOf('@@ -10,20 +10,20 @@\n' + same(3) + '-a\n+b\n' + same(3) + '+c\n' + same(3));
  const apart = patchOf('@@ -10,20 +10,20 @@\n' + same(3) + '-a\n+b\n' + same(4) + '+c\n');

  expect(file?.stops).toEqual([[3, 13]]);

  expect(apart?.stops).toEqual([
    [3, 13],
    [8, 18],
  ]);
});

test('an edit more than 30 rows below the last stop gets its own', () => {
  const file = patchOf('@@ -1,99 +1,99 @@\n+a\n' + (same(2) + '+b\n').repeat(12));

  expect(file?.stops).toEqual([
    [0, 1],
    [33, 34],
  ]);
});

test('a long change is one stop, and each layout counts its own rows', () => {
  const file = patchOf(
    '@@ -1,99 +1,99 @@\n' + '-a\n'.repeat(100) + '+b\n'.repeat(100) + same(2) + '-c\n+d\n',
  );

  const short = patchOf(
    '@@ -1,99 +1,99 @@\n' + '-a\n'.repeat(20) + '+b\n'.repeat(20) + same(2) + '-c\n+d\n',
  );

  expect(file?.stops).toEqual([
    [0, 1],
    [102, 103],
  ]);

  expect(file?.unified?.stops).toEqual([
    [0, 1],
    [202, 103],
  ]);

  expect(short?.stops).toEqual([[0, 1]]);

  expect(short?.unified?.stops).toEqual([
    [0, 1],
    [42, 23],
  ]);
});

test('says where the edited lines are in each layout, across hunks', () => {
  const file = patchOf('@@ -1,5 +1,4 @@\n same\n-a\n-b\n+c\n same\n+d\n@@ -90 +90 @@\n-e\n+f\n');

  expect(file?.edits).toEqual([
    [1, 2, 2, 2, 1],
    [4, 5, 0, 4, 1],
    [5, 90, 1, 90, 1],
  ]);

  expect(file?.unified?.edits).toEqual([
    [1, 2, 2, 2, 1],
    [5, 5, 0, 4, 1],
    [6, 90, 1, 90, 1],
  ]);
});

test('stops count on across hunks, also when Git shows no lines around an edit', () => {
  const note = '\\ No newline at end of file\n';
  const file = patchOf('@@ -1,4 +1,5 @@\n' + same(3) + '+a\n@@ -90 +91 @@\n-b\n+c\n' + note);
  const removed = patchOf('@@ -5 +4,0 @@\n-a\n@@ -7,0 +7 @@\n+b\n');
  const bare = patchOf('@@ -5 +5 @@\n-a\n+b\n@@ -8 +8 @@\n-c\n+d\n@@ -20,0 +21 @@\n+e\n');

  expect(file?.stops).toEqual([
    [3, 4],
    [4, 91],
  ]);

  expect(removed?.stops).toEqual([[0, 5, 5]]);

  expect(bare?.stops).toEqual([
    [0, 5],
    [2, 21],
  ]);
});

test('a comment under unchanged lines is a stop, unless an edit is within three lines', () => {
  const index: PatchIndex = { files: [], slices: [] };

  const comments = new Map([
    [2, 3],
    [6, 7],
    [14, 14],
    [30, 30],
  ]);

  const parser = indexPatch(['M', 'a'], index.files, index.slices, 0, new Map([['a', comments]]));

  parser.push(
    Buffer.from('diff --git a/a b/a\n@@ -1,40 +1,41 @@\n' + same(15) + '+edit\n' + same(25)),
  );

  parser.finish();

  expect(index.files[0]?.stops).toEqual([
    [1, 2],
    [15, 16],
    [29, 30],
  ]);

  expect(index.files[0]?.commented).toEqual([
    [2, 7],
    [30, 30],
  ]);
});

test('a binary file that changed is one stop, and a pure rename is none', () => {
  const names = ['R100', 'a', 'b'];
  const binary = patchOf('index 1..2 100644\nBinary files a/example and b/example differ\n');
  const renamed = patchOf('similarity index 100%\nrename from a\nrename to b\n', names);

  expect(binary?.stops).toEqual([[0, 0]]);
  expect(renamed).not.toHaveProperty('stops');
});

test('a change that starts with lines only removed keeps its old line', () => {
  const file = patchOf('@@ -1,5 +1,6 @@\n+a\n+b\n' + same(4) + '-last\n');
  const joined = patchOf('@@ -1,9 +1,9 @@\n-a\n' + same(2) + '+b\n');
  const replaced = patchOf('@@ -1,9 +1,9 @@\n-a\n+b\n' + same(2) + '-c\n');

  expect(file?.stops).toEqual([
    [0, 1],
    [6, 7, 5],
  ]);

  expect(joined?.stops).toEqual([[0, 1, 1]]);
  expect(replaced?.stops).toEqual([[0, 1]]);
});

test('a binary file that becomes a link has a stop for each', () => {
  const file = patchOf(
    'Binary files a/example and /dev/null differ\n' +
      'diff --git a/example b/example\n@@ -0,0 +1 @@\n+link\n',
    ['T', 'example'],
  );

  expect(file?.stops).toEqual([
    [0, 0],
    [1, 1],
  ]);
});

test('both halves of a changed file type have a stop', () => {
  const file = patchOf(
    '@@ -1 +0,0 @@\n-link\ndiff --git a/example b/example\n@@ -0,0 +1,2 @@\n+a\n+b\n',
    ['T', 'example'],
  );

  expect(file?.stops).toEqual([
    [0, 1, 1],
    [1, 1],
  ]);
});

test('says which lines each file hides before, between and after its hunks', () => {
  const patch =
    'diff --git a/a b/a\n--- a/a\n+++ b/a\n' +
    '@@ -11,3 +11,4 @@ first\rline above\n a\n+b\n c\n d\n' +
    '@@ -40,2 +41 @@\n a\n-b\n';

  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch([':100644 100644 a1 b2 M', 'a'], index.files, index.slices, 0);

  parser.push(Buffer.from(patch));
  parser.finish();

  expect(index.files[0]).toMatchObject({
    old: 'a1',
    gaps: [
      [1, 1, 10],
      [14, 15, 26],
      [42, 42],
    ],
    headings: ['first\rline above', ''],
  });
});

test('counts from the line after an insertion when Git shows no lines around it', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch([':100644 100644 0 0 M', 'a'], index.files, index.slices, 0);

  parser.push(Buffer.from('diff --git a/a b/a\n@@ -5,0 +6,2 @@\n+a\n+b\n'));
  parser.finish();

  expect(index.files[0]?.gaps).toEqual([
    [1, 1, 5],
    [6, 8],
  ]);
});

const gapsOf = (record: string, patch: string) => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch([record, 'a'], index.files, index.slices, 0);

  parser.push(Buffer.from(patch));
  parser.finish();

  return index.files[0]?.gaps;
};

test('hides nothing of a file that was added, deleted or changed its type', () => {
  const added = 'diff --git a/a b/a\n@@ -0,0 +1 @@\n+a\n';
  const deleted = 'diff --git a/a b/a\n@@ -1 +0,0 @@\n-a\n';

  expect(gapsOf(':000000 100644 0 0 A', added)).toBeUndefined();
  expect(gapsOf(':100644 000000 0 0 D', deleted)).toBeUndefined();
  expect(gapsOf(':100644 120000 0 0 T', deleted + added)).toBeUndefined();
  expect(gapsOf(':160000 160000 0 0 M', deleted)).toBeUndefined();
});

const hidesIn = (hunks: string) => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'example'], index.files, index.slices, 0);

  // One byte at a time, so that no character arrives whole.
  for (const byte of Buffer.from('diff --git a/example b/example\n' + hunks)) {
    parser.push(Buffer.from([byte]));
  }

  parser.finish();

  return index.files[0]?.hiddenCharacters === true;
};

test.for([
  ['an added line', '@@ -1 +1,2 @@\n a\n+b\u202E\n', true],
  ['the last line, without a line break', '@@ -1 +1,2 @@\n a\n+b\u200B', true],
  ['a line of a later hunk', '@@ -1 +1 @@\n-a\n+b\n@@ -9 +9 @@\n-c\n+d\u2066\n', true],
  ['a removed line', '@@ -1,2 +1 @@\n a\n-b\u202E\n', false],
  ['an unchanged line', '@@ -1 +1,2 @@\n a\u202E\n+b\n', false],
  ['the function beside a hunk', '@@ -9 +9 @@ a\u202E\n-b\n+c\n', false],
  ['no line', '@@ -1 +1,2 @@\n a\n+é 日本 \u{1F469}\u200D\u{1F4BB}\n', false],
] as const)('notes hidden characters only when they are added: %s', ([, hunks, isNoted]) => {
  expect(hidesIn(hunks)).toBe(isNoted);
});

test.for([
  ['a new file', '@@ -0,0 +1,2 @@\n+\uFEFFa\n+b\n', false],
  ['an edited first line', '@@ -1,2 +1,2 @@\n-a\n+\uFEFFb\n c\n', false],
  ['a later line', '@@ -0,0 +1,2 @@\n+a\n+\uFEFFb\n', true],
  ['a line after an unchanged one', '@@ -1 +1,2 @@\n a\n+\uFEFFb\n', true],
  ['the first line of a later hunk', '@@ -9,0 +10 @@\n+\uFEFFb\n', true],
  ['the middle of the first line', '@@ -0,0 +1 @@\n+a\uFEFFb\n', true],
  ['the start of the first line, twice', '@@ -0,0 +1 @@\n+\uFEFF\uFEFFb\n', true],
] as const)('a byte order mark is hidden unless it starts the file: %s', ([, hunks, isNoted]) => {
  expect(hidesIn(hunks)).toBe(isNoted);
});

test('notes the lines that moved within a file, and none for the next file', () => {
  const index: PatchIndex = { files: [], slices: [] };
  const parser = indexPatch(['M', 'one', 'M', 'two'], index.files, index.slices, 0);
  const block = ['const total = sum(prices);', 'note(total);', 'return format(total);'];
  const written = (marker: string) => block.map((text) => marker + text + '\n').join('');
  const body = '@@ -4,3 +4,0 @@\n' + written('-') + '@@ -30,0 +28,3 @@\n' + written('+');
  const other = '@@ -1,3 +1,0 @@\n' + written('-');

  parser.push(Buffer.from('diff --git a/one b/one\n' + body + 'diff --git a/two b/two\n' + other));

  parser.finish();
  expect(index.files.map(({ moves }) => moves)).toEqual([[[4, 28, 3]], undefined]);
});
