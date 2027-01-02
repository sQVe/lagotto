import { expect, test } from 'vitest';

import { markMoves } from './movedLines.ts';

const cell = (lineType: string, columnNumber: number, move?: string) => {
  const attributes = new Set<string>();

  return {
    dataset: {
      lineType,
      columnNumber: String(columnNumber),
      ...(move !== undefined && { move }),
    } as DOMStringMap,
    toggleAttribute: (name: string, isOn: boolean) => {
      attributes[isOn ? 'add' : 'delete'](name);
    },
    attributes,
  };
};

const mark = (cells: readonly ReturnType<typeof cell>[], moves?: [number, number, number][]) => {
  markMoves({ querySelectorAll: () => cells } as unknown as ShadowRoot, moves);

  return cells.map(({ dataset, attributes }) => [dataset.move, attributes.has('data-other-move')]);
};

test('marks the old and the new lines of a move, and each next move in another color', () => {
  const cells = [
    cell('change-deletion', 3),
    cell('change-deletion', 5),
    cell('change-addition', 3),
    cell('change-addition', 20),
    cell('context', 4),
  ];

  const marks = mark(cells, [
    [3, 20, 2],
    [18, 3, 2],
  ]);

  expect(marks).toEqual([
    ['0', false],
    [undefined, false],
    ['1', true],
    ['0', false],
    [undefined, false],
  ]);
});

test('says where each moved line was or went', () => {
  const cells = [cell('change-deletion', 4), cell('change-addition', 21), cell('context', 4)];

  mark(cells, [[3, 20, 2]]);

  expect(cells.map(({ dataset }) => dataset.tip)).toEqual([
    'Moved to line 21, unchanged',
    'Moved from line 4, unchanged',
    undefined,
  ]);
});

test('takes the marks off a page that is used again for a file without moves', () => {
  const used = cell('change-addition', 3);

  mark([used], [[9, 3, 1]]);

  expect(mark([used])).toEqual([[undefined, false]]);
  expect(used.dataset).not.toHaveProperty('tip');
});
