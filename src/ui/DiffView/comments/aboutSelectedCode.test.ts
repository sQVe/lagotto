import { parsePatchFiles } from '@pierre/diffs';
import { expect, test } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import type { Selected } from '../selection/selection.ts';
import { commentSubjects } from './about.ts';

const pageOf = (name: string, ...lines: readonly string[]) =>
  [`diff --git a/${name} b/${name}`, `--- a/${name}`, `+++ b/${name}`, ...lines, ''].join('\n');

const pages = [
  pageOf('one.ts', '@@ -0,0 +1,2 @@', '+first', '+last'),
  pageOf('gone.ts', '@@ -1 +0,0 @@', '-gone'),
  pageOf('two.ts', '@@ -0,0 +1,2 @@', '+next', '+after'),
];

const blocks = pages.map((_, index): Block => ({
  top: index * 100,
  height: 100,
  index,
  page: index,
  rows: 2,
  file: {
    path: `${index}.ts`,
    first: index,
    pages: [2],
    label: 'Modified',
    kind: 'change',
    additions: 2,
    deletions: 0,
  },
}));

const documents = { loaded: new Map(), rendered: new Set<number>() };

const subjectsFrom = (offset: number, end: number) => {
  const code: Selected = {
    kind: 'code',
    side: 'right',
    first: { page: 0, line: 1, offset },
    last: { page: end, line: 0, offset: 4 },
    pages: [0, 1, 2].slice(0, end + 1),
  };

  return commentSubjects({
    comments: { fits: () => true },
    blocks: () => blocks,
    documents,
    gaps: { partsOf: () => ({ above: [], hidden: undefined, below: [] }) },
    cache: { load: async (page) => pages[page] ?? '' },
    diffOf: (_, text) => parsePatchFiles(text)[0]?.files[0] ?? null,
    marks: {
      hunkOf: async () => undefined,
      linesOf: async () => ({ old: [], new: [] }),
    },
    layout: () => 'split',
    selected: () => [code],
    currentStop: () => undefined,
    isClosed: () => false,
  });
};

/** What a comment would be about, from a character of one file to a character of another one. */
const aboutFrom = async (offset: number, end: number) => {
  const about = await subjectsFrom(offset, end).aboutSelected();

  return about && { index: about.index, start: about.first.block.index, ...about.covered };
};

test.for([
  ['inside the last line of a file is about that file', 2, 0, 2],
  ['past the last line of a file is about the next one with selected code', 4, 2, 1],
] as const)('a selection that starts %s', async ([, offset, index, line]) => {
  const about = await aboutFrom(offset, 2);

  expect(about).toMatchObject({ index, start: index, lines: { old: [], new: [[line, line]] } });
});

test('a selection without a line in any file gives nothing to comment on', async () => {
  expect(await aboutFrom(4, 1)).toBeUndefined();
});

test('a copy has the lines of every file in the selection', async () => {
  const places = await subjectsFrom(2, 2).aboutPlaces();

  expect(places.map(({ index, covered }) => [index, covered.lines.new])).toEqual([
    [0, [[2, 2]]],
    [2, [[1, 1]]],
  ]);
});
