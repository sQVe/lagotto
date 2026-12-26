import { expect, test } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import type { Asked } from './about.ts';
import { starting } from './starting.ts';

const onLine = (line: number): Asked => ({
  index: 0,
  covered: { lines: { old: [], new: [[line, line]] }, under: 'new' },
});

const file = {
  path: 'src/cart.ts',
  first: 0,
  pages: [40],
  label: 'Modified',
  kind: 'change',
  additions: 1,
  deletions: 0,
};

const block: Block = { top: 0, height: 100, file, index: 0, page: 0, rows: 40 };

const aboutOn = (asked: Asked) => ({ ...asked, first: { block, row: 0 }, last: block });

/** A version of the review where the reader is at line 3. */
const open = (isHeldBack: boolean) => {
  const added: (Asked['covered'] | undefined)[] = [];
  let putOff = 0;
  let finished: Promise<void> = Promise.resolve();

  const start = starting({
    mounted: new Map(),
    comments: {
      add: (_index, covered) => {
        added.push(covered);
      },
    },
    subjects: {
      aboutHere: () => Promise.resolve(aboutOn(onLine(3))),
      aboutAgain: aboutOn,
      pageOf: () => Promise.resolve(block),
    },
    once: (action) => {
      finished = action(() => true);
    },
    clearSelection: () => {},
    isHeldBack: () => isHeldBack,
    putOff: () => {
      putOff++;
    },
    goTo: () => {},
  });

  const comment = async (asked?: Asked) => {
    start(asked);
    await finished;

    return { added, putOff };
  };

  return comment;
};

test.for([
  ['where the reader is', undefined, onLine(3)],
  ['on the lines that an older version was asked for', onLine(7), onLine(7)],
] as const)('a comment starts %s', async ([, asked, expected]) => {
  const comment = open(false);

  expect(await comment(asked)).toEqual({ added: [expected.covered], putOff: 0 });
});

test('a version that is not on screen, or about to go, leaves the comment to the next one', async () => {
  const comment = open(true);

  expect(await comment()).toEqual({ added: [], putOff: 1 });
});
