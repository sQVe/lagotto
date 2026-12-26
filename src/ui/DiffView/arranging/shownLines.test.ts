import { expect, test } from 'vitest';

import { loadDocument, reveal } from '../prose/prose.ts';
import { shownLines } from './shownLines.ts';
import type { Told } from './shownLines.ts';

const block = Array.from({ length: 10 }, (_, line) => `Sentence ${String(line + 1)}.`);
const base = ['One.', '', 'Two.', '', 'Three.', '', 'Four.', '', ...block, '', 'Five.', ''];

const patch = [
  '@@ -14,7 +14,7 @@',
  ' Sentence 6.',
  ' Sentence 7.',
  ' Sentence 8.',
  '-Sentence 9.',
  '+Sentence nine.',
  ' Sentence 10.',
  ' ',
  ' Five.',
  '',
];

/** The lines that a rendered document tells, beside the first line of each block that it draws. */
const tellDocument = async (opened: readonly number[] = []) => {
  const view = await loadDocument(
    0,
    { first: 0, pages: [1] },
    async () => base.join('\n'),
    async () => patch.join('\n'),
    new AbortController().signal,
  );

  const told: Told['opened'][] = [];

  const shown = shownLines({
    files: [{ markdown: true }],
    documents: { rendered: new Set([0]), loaded: new Map([[0, view]]) },
    expansions: new Map([[0, view.expanded]]),
    gaps: { openedIn: () => [], shown: () => undefined },
    tell: (now) => {
      told.push(...Array.from(now.values(), (file) => file.opened));
    },
  });

  for (const place of opened) {
    reveal(view, place, place);
  }

  shown.report([0]);

  const drawn = view.visible.flatMap(({ start, gap }) => (gap ? [] : [start + 1]));

  return { drawn, told };
};

test('tells every line of the blocks that a rendered document draws around a change', async () => {
  const { drawn, told } = await tellDocument();

  expect(drawn).toEqual([5, 7, 9, 20]);

  expect(told).toEqual([
    [
      [5, 5],
      [7, 7],
      [9, 18],
      [20, 20],
    ],
  ]);
});

test('tells the lines of a hidden block that the reader opened', async () => {
  const { drawn, told } = await tellDocument([0]);

  expect(drawn).toEqual([1, 5, 7, 9, 20]);
  expect(told[0]).toContainEqual([1, 1]);
  expect(told[0]).not.toContainEqual([3, 3]);
});
