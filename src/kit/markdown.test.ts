import { expect, test } from 'vitest';

import { compareDocuments, reconstruct, contextRows } from './markdown.ts';

test('rebuilds both sides across split replacement pages and distant hunks', () => {
  const result = reconstruct('a\nb\nc\nd\ne\n', [
    '@@ -1,1 +1,1 @@\n-a\n+A\n',
    '@@ -2,1 +2,1 @@\n-b\n+B\n',
    '@@ -5,1 +5,1 @@\n-e\n+E\n',
  ]);

  expect(result.after).toBe('A\nB\nc\nd\nE\n');
  expect(result.pages).toEqual([0, 1, 1, 1, 2]);
});

test('marks only the changed word and folds distant paragraphs', () => {
  const base = 'Intro.\n\nOne.\n\nTwo.\n\nThree.\n\nRead the old guide.\n';

  const rows = compareDocuments(
    reconstruct(base, ['@@ -9 +9 @@\n-Read the old guide.\n+Read the new guide.\n']),
  );

  const edits = rows
    .at(-1)
    ?.parts.filter((p) => p.tag === 'ins' || p.tag === 'del')
    .map((p) => p.text);

  expect(edits).toEqual(['old', 'new']);

  const folded = contextRows(rows, new Set());
  const open = contextRows(rows, new Set(rows.keys()));
  expect(folded.some((row) => row.gap)).toBe(true);
  expect(open.some((row) => row.gap)).toBe(false);
});

test('signals changed destinations, comments and reflows that prose can conceal', () => {
  for (const [a, b] of [
    ['[doc](a)', '[doc](b)'],
    ['<!-- old -->', '<!-- new -->'],
    ['one two', 'one\ntwo'],
  ]) {
    const rows = compareDocuments(
      reconstruct(a + '\n', ['@@ -1 +1 @@\n-' + a + '\n+' + b?.replace('\n', '\n+') + '\n']),
    );

    expect(rows.some((row) => row.hidden)).toBe(true);
  }
});

test('keeps fenced code literal and table rows separate while comparing formatted words', () => {
  const text = '| A | B |\n|---|---|\n| x | y |\n\n```ts\n  const y = 1;\n```\n';

  const rows = compareDocuments(
    reconstruct(text, [
      '@@ -3 +3 @@\n-| x | y |\n+| x | **z** |\n',
      '@@ -6 +6 @@\n-  const y = 1;\n+  const y = 2;\n',
    ]),
  );

  expect(rows.find((row) => row.style === 'tableRow')?.parts).toContainEqual(
    expect.objectContaining({ text: 'z', marks: ['strong'], tag: 'ins' }),
  );

  expect(rows.find((row) => row.style === 'pre')?.parts[0]?.text).toBe('  const y = ');
});

test('flags a separate whitespace-only hunk alongside a visible edit', () => {
  const rows = compareDocuments(
    reconstruct('one\n\ntwo\n\nthree\n', ['@@ -1 +1 @@\n-one\n+new\n', '@@ -4 +4 @@\n-\n+  \n']),
  );

  expect(rows.find((row) => row.page === 1 && row.hidden)).toBeDefined();
});

test('keeps table headers and ordered list numbers when opening distant context', () => {
  const body = Array.from({ length: 12 }, (_, i) => '| row ' + i + ' |').join('\n');
  const base = '3. Start\n4. Stop\n\n| Title |\n| --- |\n' + body + '\n';

  const rows = compareDocuments(
    reconstruct(base, ['@@ -17 +17 @@\n-| row 11 |\n+| row twelve |\n']),
  );

  expect(rows[1]?.bullet).toBe('4.');
  const visible = contextRows(rows, new Set());
  expect(visible.some((row) => !row.gap && row.style === 'tableHead')).toBe(true);
});

test('resolves a reference outside the hunk and preserves inline code on insertion', () => {
  const source = 'Use [the guide][g].\n\nMore text.\n\n[g]: https://example.org/guide\n';

  const rows = compareDocuments(
    reconstruct(source, [
      '@@ -1 +1 @@\n-Use [the guide][g].\n+Use [the guide][g] with `pnpm dev`.\n',
    ]),
  );

  expect(rows[0]?.parts).toContainEqual(
    expect.objectContaining({ text: 'the guide', href: 'https://example.org/guide' }),
  );

  expect(rows[0]?.parts).toContainEqual(
    expect.objectContaining({ text: 'pnpm dev', marks: ['code'], tag: 'ins' }),
  );
});

test('rejects a patch that does not match the snapshot', () => {
  expect(() => reconstruct('different\n', ['@@ -1 +1 @@\n-old\n+new\n'])).toThrow(
    'Use source for this document',
  );
});

test('reconstructs additions, deletions and missing final newlines', () => {
  const added = reconstruct('', ['@@ -0,0 +1 @@\n+first\n\\ No newline at end of file\n']);
  expect(added.after).toBe('first');
  expect(compareDocuments(added)[0]?.parts[0]?.tag).toBe('ins');
  const deleted = reconstruct('first\n', ['@@ -1 +0,0 @@\n-first\n']);
  expect(deleted.after).toBe('');
  expect(compareDocuments(deleted)[0]?.parts[0]?.tag).toBe('del');
});
