import { expect, test } from 'vitest';

import { gapStore } from '../gaps/gaps.ts';
import { layout } from '../layout/reviewLayout.ts';
import { aroundOf } from './around.ts';

const never = () => Promise.withResolvers<never>().promise;

test('says what is hidden before and after each page of a file', () => {
  const file = {
    first: 0,
    path: 'a.ts',
    pages: [96, 4, 1],
    breaks: [2],
    gaps: [[1, 1, 50] as const, [151, 51, 20] as const, [171, 72] as const],
    label: 'Modified',
    kind: 'change',
    additions: 1,
    deletions: 100,
  };

  const readers = { old: never, hidden: never };
  const gaps = gapStore([file], never, readers, new AbortController().signal, () => undefined);

  const { blocks } = layout(
    [file],
    new Set(),
    new Map(),
    { rendered: new Set(), loaded: new Map(), measured: new WeakMap(), estimates: new Map() },
    [0],
    'unified',
    gaps,
  );

  const pages = blocks.filter(({ rows }) => rows !== undefined);
  const top = { old: [1, 50], new: [1, 50] };
  const middle = { old: [151, 170], new: [51, 70] };

  expect(pages.map((page) => aroundOf(blocks, gaps, page))).toEqual([
    { isFirst: true, before: top, after: 'page' },
    { isFirst: false, before: undefined, after: middle },
    { isFirst: false, before: middle, after: 'end' },
  ]);
});
