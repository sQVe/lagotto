import { expect, test } from 'vitest';

import { rowHeights } from '../style/rowHeights.ts';
import { coveredPick } from './listPlace.ts';

const { fileRow } = rowHeights;

const row = (index: number, picked: 'current' | 'added' | 'no', folders = 1) => ({
  index,
  path: `Files/${index}.ts`,
  ancestorPaths: Array.from({ length: folders }, (_, depth) => `folder ${depth}`),
  isSelected: picked === 'current',
  isFocused: picked === 'added',
});

test.for([
  ['the file added last', [row(8, 'current'), row(9, 'added')], 10, 8.5, 9],
  ['the current file', [row(8, 'no'), row(9, 'current')], 10, 8.5, 9],
  ['nothing when both still show', [row(3, 'current'), row(4, 'added')], 10, 8.5, undefined],
  ['nothing when no file was picked there', [row(9, 'no')], 10, 8.5, undefined],
  ['nothing when the file was out of sight before', [row(12, 'added')], 10, 8.5, undefined],
  ['the file that more folders cover in a higher list', [row(2, 'current', 4)], 3, 6, 2],
] as const)('a list that changes its height covers %s', ([, rows, before, after, covered]) => {
  expect(coveredPick(rows, 0, before * fileRow, after * fileRow)?.index).toBe(covered);
});
