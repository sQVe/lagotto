import { expect, test } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import { commentSubjects } from './about.ts';

/** A new file, which does not tell where its pages start. */
const file = {
  path: 'src/cart.ts',
  first: 4,
  pages: [100, 100],
  gaps: [[0, 9]] as const,
  label: 'Added',
  kind: 'addition',
  additions: 200,
  deletions: 0,
};

const block = { top: 0, height: 100, file, index: 2 };
const header: Block = { ...block, page: -1 };
const firstPage: Block = { ...block, page: 4, rows: 100 };
const secondPage: Block = { ...block, page: 5, rows: 100 };

const nothing = { old: [], new: [] };

const { aboutAgain } = commentSubjects({
  comments: { fits: () => true },
  blocks: () => [{ ...header, index: 1 }, header, firstPage, secondPage],
  documents: { loaded: new Map(), rendered: new Set() },
  gaps: { partsOf: () => ({ above: [], hidden: undefined, below: [] }) },
  cache: { load: () => Promise.resolve('') },
  diffOf: () => null,
  marks: { hunkOf: () => Promise.resolve(undefined), linesOf: () => Promise.resolve(nothing) },
  layout: () => 'split',
  selected: () => [],
  currentStop: () => undefined,
  isClosed: () => false,
});

test.for([
  ['on its first page', 20, firstPage],
  ['on a later page', 150, secondPage],
  ['before its first page', 3, header],
] as const)(
  'lines of an older version are looked for from where they can be: %s',
  ([, line, from]) => {
    const covered = { lines: { old: [], new: [[line, line]] }, under: 'new' } as const;

    expect(aboutAgain({ index: 2, covered })?.first.block).toBe(from);
  },
);
