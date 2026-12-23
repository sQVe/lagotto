import { expect, test } from 'vitest';

import { gapStore } from './gaps/gaps.ts';
import { layout } from './layout/reviewLayout.ts';
import type { Documents } from './layout/reviewLayout.ts';
import { placeOf } from './matchMarks.ts';
import type { Search } from './matchMarks.ts';
import { compareDocuments } from './prose/markdown.ts';
import { reconstruct } from './prose/reconstruct.ts';

const file = {
  first: 0,
  path: 'a',
  pages: [96, 10],
  unified: { first: 2, pages: [96, 30], starts: { split: [], unified: [] } },
  label: 'Modified',
  kind: 'change',
  additions: 10,
  deletions: 0,
};

const documents = (): Documents => ({
  rendered: new Set(),
  loaded: new Map(),
  measured: new WeakMap(),
  estimates: new Map(),
});

const at = (line: number, kind: 'added' | 'removed' = 'added') => ({
  query: 'retry',
  lines: [
    {
      file: 1,
      kind,
      line,
      places: [
        [1, 4],
        [1, 20],
      ] as const,
      count: 1,
    },
  ],
  row: 0,
  nth: 0,
});

test.for([
  ['split', 1, 4],
  ['unified', 3, 20],
] as const)('finds the page and the row of a match in %s', ([arrangement, page, row]) => {
  const files = [file, { ...file, first: 10, unified: { ...file.unified, first: 12 } }];

  const { blocks } = layout(files, new Set(), new Map(), documents(), undefined, arrangement);

  const place = placeOf(at(100), blocks, arrangement);

  expect(place).toMatchObject({ block: { index: 1, page: 10 + page }, row });
});

const read = async () => '';

test('finds a match in hidden code that is open', () => {
  const source = {
    ...file,
    breaks: [1],
    gaps: [
      [1, 6, 4],
      [90, 95, 40],
      [140, 145],
    ] as const,
  };

  const readers = { old: async () => ({ lines: 140, headings: [] }), hidden: read };
  const gaps = gapStore([source], read, readers, new AbortController().signal, () => undefined);

  gaps.open(0, 1, 'below');

  const { blocks } = layout([source], new Set(), new Map(), documents(), undefined, 'split', gaps);

  const placeAt = (line: number, places?: Search['lines'][number]['places']) => {
    const own = places ? { places } : {};
    const found = { file: 0, kind: 'unchanged' as const, line, count: 1, ...own };

    return placeOf({ query: 'retry', lines: [found], row: 0, nth: 0 }, blocks, 'split');
  };

  const besideGap = [
    [1, 0],
    [1, 0],
  ] as const;

  expect(placeAt(135, besideGap)).toMatchObject({ block: { page: 1, rows: 10 }, row: 0 });
  expect(placeAt(114)).toBeUndefined();
  expect(placeAt(118)).toMatchObject({ block: { gap: 1, next: 115 }, row: 3 });
});

test('a closed file has no place for its matches', () => {
  const { blocks } = layout([file, file], new Set([1]), new Map(), documents());

  expect(placeOf(at(3), blocks, 'split')).toBeUndefined();
});

test('finds the block of a document that shows a line of its source', () => {
  const before = '# Guide\n\nFirst line\nsecond line\n\nOld end\n';
  const patch = '@@ -3,4 +3,4 @@\n First line\n second line\n \n-Old end\n+New end\n';
  const rows = compareDocuments(reconstruct(before, [patch]));
  const loaded = documents();

  loaded.rendered.add(1);
  loaded.loaded.set(1, { rows, visible: rows, expanded: new Set(), passages: new Map() });

  const { blocks } = layout([file, file], new Set(), new Map(), loaded);

  const textAt = (line: number, kind: 'added' | 'removed' = 'added') =>
    placeOf(at(line, kind), blocks, 'split')
      ?.block.row?.parts.map(({ text }) => text)
      .join('');

  expect(textAt(4)).toContain('second line');
  expect(textAt(6)).toContain('New');
  expect(textAt(6, 'removed')).toContain('Old');
  // Nothing shows a line this far down, so take what is above it.
  expect(textAt(9)).toContain('New');
});

test('the line that opens a block of code goes to that block', () => {
  const before = '# Guide\n\n```typescript\nconst a = 1;\n```\n\nOld end\n';
  const patch = '@@ -7 +7 @@\n-Old end\n+New end\n';
  const rows = compareDocuments(reconstruct(before, [patch]));
  const loaded = documents();

  loaded.rendered.add(1);
  loaded.loaded.set(1, { rows, visible: rows, expanded: new Set(), passages: new Map() });

  const { blocks } = layout([file, file], new Set(), new Map(), loaded);
  const place = placeOf(at(3), blocks, 'split');

  const shown = place?.block.row?.parts.map(({ text }) => text).join('');

  expect(shown).toContain('const a');
});
