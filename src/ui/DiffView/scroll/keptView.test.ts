import { expect, test } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import { keptView } from './keptView.ts';

const file = {
  first: 0,
  path: 'code.ts',
  pages: [10],
  label: 'Modified',
  kind: 'change',
  additions: 1,
  deletions: 0,
};

const block = (part: Partial<Block> & Pick<Block, 'page' | 'top'>): Block => ({
  height: 100,
  file,
  index: 0,
  ...part,
});

const change = { page: 0, rows: 10 };
const opened = { page: 7, rows: 5, gap: 0 };
const noRows = () => undefined;

test('keeps the first code on screen that is still there', () => {
  const before = [block({ ...opened, top: 0 }), block({ ...change, top: 100 })];
  const now = [block({ page: 0, gap: 0, top: 0, height: 28 }), block({ ...change, top: 28 })];
  const kept = keptView(before, { top: 60, height: 300 }, noRows)(now);

  expect(kept).toEqual({ block: now[1], distance: 40 });
});

test('goes to the gap that took all lines on screen', () => {
  const before = [block({ ...opened, top: 0, height: 900 }), block({ ...change, top: 900 })];

  const now = [block({ page: 0, gap: 0, top: 0, height: 28 }), block({ ...change, top: 28 })];
  const kept = keptView(before, { top: 200, height: 300 }, noRows)(now);

  expect(kept).toEqual({ block: now[0], distance: 0 });
});
