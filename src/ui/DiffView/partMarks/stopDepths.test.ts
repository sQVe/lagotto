import { expect, test } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import type { Mounted } from '../mounted.ts';
import { stopDepths } from './stopDepths.ts';

interface Drawn {
  /** What is in the element of the block, by its selector. */
  readonly parts?: Readonly<Record<string, unknown>>;
  readonly height?: number;
  readonly isDrawing?: boolean;
}

const rowHeight = 20;
const box = (top: number, bottom: number) => () => ({ top, bottom });

/** Lines of code from 100 down, of which the second one wraps over three rows. */
const lines = [box(100, 120), box(120, 180), box(180, 200)].map((getBoundingClientRect, row) => ({
  dataset: { lineIndex: `${row},${row}` },
  getBoundingClientRect,
}));

/** Where the second row of a block ends, or the block itself when it has no rows of code. */
const bottomIn = (
  rows: number | undefined,
  { parts = {}, height = 100, isDrawing = false }: Drawn,
) => {
  const block = { page: 0, index: 0, top: 0, height, rows, file: {} } as Block;

  const element = {
    dataset: { height: String(height) },
    style: { height: '' },
    getBoundingClientRect: box(100, 100 + height),
    querySelector: (selector: string) => parts[selector] ?? null,
  };

  const { bottomOf } = stopDepths({
    mounted: new Map([[0, { block, element } as unknown as Mounted]]),
    stops: { ofBlock: () => [] },
    drawing: () => ({ layout: 'unified', connected: false, wrap: true }),
    rowHeight: () => rowHeight,
    isDrawing: () => isDrawing,
  });

  return bottomOf({ block, row: 1 });
};

const code = { 'diffs-container': { shadowRoot: { querySelectorAll: () => lines } } };

test('a wrapped line ends after its last row', () => {
  expect(bottomIn(3, { parts: code })).toBe(80);
});

test('a line ends after one row when nothing wraps', () => {
  expect(bottomIn(3, { parts: code, height: 3 * rowHeight })).toBe(40);
});

test('a line ends at a guess until its page is drawn', () => {
  expect(bottomIn(3, {})).toBe(40);
  expect(bottomIn(3, { parts: code, isDrawing: true })).toBe(40);
});

test('a block of a document ends above the comments in it', () => {
  const parts = { '.rowNotes': { getBoundingClientRect: box(160, 200) } };

  expect(bottomIn(undefined, {})).toBe(100);
  expect(bottomIn(undefined, { parts })).toBe(60);
});
