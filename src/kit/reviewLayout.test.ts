import { expect, test } from 'vitest';

import { dockedHeader, headerHeight, layout } from './reviewLayout.ts';

const files = Array.from({ length: 4 }, (_, index) => ({
  first: index,
  path: String(index),
  pages: [10],
  label: 'Modified',
  kind: 'change',
}));

const plan = layout(files, new Set([1, 2]), new Map([[0, 200.25]]), {
  rendered: new Set(),
  loaded: new Map(),
  measured: new WeakMap(),
  estimates: new Map(),
});

test('starts the first body at zero and reserves one boundary per later file', () => {
  expect(plan.blocks[1]?.top).toBe(0);
  expect(plan.offsets).toEqual([0, 238.25, 276.25, 314.25]);
  expect(plan.top).toBe(514.25);
});

test('keeps the dock on the previous file until the incoming header fully passes', () => {
  for (const [index, top] of plan.offsets.entries()) {
    expect(dockedHeader(plan.headers, top)?.index).toBe(index);
    expect(dockedHeader(plan.headers, top)?.page).toBe(-1);
  }

  for (const [index, top] of plan.offsets.slice(1).entries()) {
    expect(dockedHeader(plan.headers, top - 0.01)?.index).toBe(index);
    expect(dockedHeader(plan.headers, top - headerHeight)?.index).toBe(index);
  }
});

test('finds the last header at the end of the document and handles empty reviews', () => {
  expect(dockedHeader(plan.headers, plan.top)?.index).toBe(3);
  expect(dockedHeader([], 0)).toBeUndefined();
});
