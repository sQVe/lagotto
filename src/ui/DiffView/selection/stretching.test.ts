import { expect, test } from 'vitest';

import type { CodeRange } from './codeRange.ts';
import type { Pick } from './picks.ts';
import type { RowRange } from './rowRanges.ts';
import { firstBetween, stretching } from './stretching.ts';

const kinds = new Map([
  [' ', 'context'],
  ['-', 'change-deletion'],
  ['+', 'change-addition'],
]);

const rowHeight = 20;

/** A page drawn in one column, with the sign of each of its rows. */
const drawPage = (signs: string, page: number, top: number) => {
  const rows = Array.from(signs, (sign, at) => {
    const start = top + at * rowHeight;

    return {
      dataset: { lineType: kinds.get(sign) },
      closest: () => null,
      getBoundingClientRect: () => ({ top: start, bottom: start + rowHeight }),
    };
  });

  const host = {
    closest: () => ({ dataset: { page: String(page) } }),
    getBoundingClientRect: () => ({ top, bottom: top + rows.length * rowHeight }),
  };

  const shadowRoot = {
    host,
    querySelectorAll: (selector: string) =>
      rows.filter(
        ({ dataset }) => !selector.includes(`:not([data-line-type="${dataset.lineType}"])`),
      ),
  };

  return Object.assign(host, { shadowRoot });
};

const prepare = (...signs: readonly string[]) => {
  const drawn = signs.map((of, page) => drawPage(of, page, page * 100));
  let hosts = drawn;
  let picks: readonly Pick[] = [];
  let anchor: RowRange | undefined;

  // SAFETY: selecting reads only these parts of the drawn pages.
  const node = { querySelectorAll: () => hosts } as unknown as HTMLElement;

  const lines = stretching({
    node,
    pages: () => signs.map((_, page) => page),
    selected: () => ({ picks, anchor, isDragging: false }),
    show(next, from) {
      picks = next;
      anchor = from;
    },
  });

  const selected = () =>
    picks
      .flatMap((pick) => (pick.kind === 'code' ? pick.ranges : []))
      .map(
        ({ side, first, last }) => `${side} ${first.page}:${first.line}-${last.page}:${last.line}`,
      );

  return {
    node,
    lines,
    selected,
    countPicks: () => picks.length,
    pick(ranges: readonly CodeRange[], from?: RowRange) {
      picks = [{ kind: 'code', ranges }];
      anchor = from;
    },
    draw(...pages: readonly number[]) {
      hosts = drawn.filter((_, page) => pages.includes(page));
    },
  };
};

test('goes down one column through both versions, a row at a time', () => {
  const { lines, selected } = prepare(' --++ ');

  lines.selectLine({ side: 'right', page: 0, line: 0 });
  expect(selected()).toEqual(['left 0:0-0:0', 'right 0:0-0:0']);

  lines.step(1);
  expect(selected()).toEqual(['left 0:1-0:1']);

  lines.step(1);
  lines.step(1);
  expect(selected()).toEqual(['right 0:1-0:1']);

  lines.step(-1);
  expect(selected()).toEqual(['left 0:2-0:2']);
});

test('selects everything between two rows of one column, and lets go of it again', () => {
  const { lines, selected } = prepare(' --++ ');

  lines.selectLine({ side: 'left', page: 0, line: 2 });
  lines.stretch(1);
  lines.stretch(1);
  expect(selected()).toEqual(['left 0:2-0:2', 'right 0:1-0:2']);

  lines.stretch(-1);
  lines.stretch(-1);
  expect(selected()).toEqual(['left 0:2-0:2']);

  lines.stretch(-1);
  lines.stretch(-1);
  expect(selected()).toEqual(['left 0:0-0:2', 'right 0:0-0:0']);

  lines.stretch(1);
  expect(selected()).toEqual(['left 0:1-0:2']);
});

test('goes on to the next page in one column, also after the first one is no longer drawn', () => {
  const { lines, selected, draw } = prepare('+-', '-+ ');

  lines.selectLine({ side: 'right', page: 0, line: 0 });
  lines.stretch(1);
  lines.stretch(1);
  draw(1);
  lines.stretch(1);

  expect(selected()).toEqual(['left 0:0-1:0', 'right 0:0-1:0']);
});

const from = (page: number, line: number, offset: number) => ({ page, line, offset });

test('goes on from the end of a change that was picked whole in one column', () => {
  const { lines, selected, pick } = prepare(' -++ ');

  pick([
    { side: 'left', first: from(0, 1, 0), last: from(0, 1, Infinity) },
    { side: 'right', first: from(0, 1, 0), last: from(0, 2, Infinity) },
  ]);

  lines.stretch(1);
  expect(selected()).toEqual(['left 0:1-0:2', 'right 0:1-0:3']);

  lines.stretch(-1);
  lines.stretch(-1);
  expect(selected()).toEqual(['left 0:1-0:1', 'right 0:1-0:1']);
});

test('keeps a row out that was taken out of the selection in one column', () => {
  const { lines, selected, pick } = prepare(' --++ ');

  pick([
    { side: 'left', first: from(0, 1, 0), last: from(0, 1, Infinity) },
    { side: 'right', first: from(0, 1, 0), last: from(0, 1, Infinity) },
  ]);

  lines.stretch(1);
  expect(selected()).toEqual(['left 0:1-0:1', 'right 0:1-0:2']);

  lines.stretch(-1);
  lines.stretch(-1);
  expect(selected()).toEqual(['left 0:1-0:1', 'left 0:2-0:2', 'right 0:1-0:1']);
});

test('stays one pick around a row that was taken out, so that a copy has one version of it', () => {
  const { lines, countPicks, selected, pick } = prepare(' --++ ');

  pick([
    { side: 'left', first: from(0, 1, 0), last: from(0, 1, Infinity) },
    { side: 'right', first: from(0, 1, 0), last: from(0, 1, Infinity) },
  ]);

  lines.stretch(1);
  lines.stretch(1);

  expect(selected()).toEqual(['left 0:1-0:1', 'left 0:3-0:3', 'right 0:1-0:3']);
  expect(countPicks()).toBe(1);
});

test('leaves the row out where the selection started, once that was taken out', () => {
  const { lines, selected, pick } = prepare(' -++ ');

  // The removed line was the first one selected, and then the two added lines below it.
  pick(
    [{ side: 'right', first: from(0, 1, 0), last: from(0, 2, Infinity) }],
    [
      { side: 'left', first: from(0, 1, 0), last: from(0, 1, Infinity) },
      { side: 'right', first: from(0, 1, 0), last: from(0, 0, Infinity) },
    ],
  );

  lines.stretch(1);
  expect(selected()).toEqual(['left 0:2-0:2', 'right 0:1-0:3']);
});

test('goes up from a row without filling the gap right above it', () => {
  const { lines, selected, pick } = prepare(' -+++ ');

  // The first added line was taken out between the removed one and the last two.
  pick(
    [
      { side: 'left', first: from(0, 1, 0), last: from(0, 1, Infinity) },
      { side: 'right', first: from(0, 2, 0), last: from(0, 2, Infinity) },
    ],
    [
      { side: 'left', first: from(0, 2, 0), last: from(0, 1, Infinity) },
      { side: 'right', first: from(0, 2, 0), last: from(0, 2, Infinity) },
    ],
  );

  lines.stretch(1);
  expect(selected()).toEqual(['left 0:1-0:1', 'right 0:2-0:3']);
});

test('selects to the last row on screen in one column, and from the first one there', () => {
  const { node, lines, selected } = prepare('--++++');

  lines.selectLine({ side: 'left', page: 0, line: 1 });
  lines.stretchTo(1, 0, 90);
  expect(selected()).toEqual(['left 0:1-0:1', 'right 0:0-0:1']);

  expect(firstBetween(node, 10, 100)).toEqual({ side: 'left', page: 0, line: 1 });
});
