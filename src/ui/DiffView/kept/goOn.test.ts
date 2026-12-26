import { expect, test, vi } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import type { Stop } from '../layout/stops.ts';
import { goOn } from './goOn.ts';

const text = '@@ -1,4 +1,6 @@\n one\n+two\n three\n+four\n five\n six\n';

const rowHeight = 20;

/** Goes on from a line of the new version, where the changes are on its second and fourth row. */
const goOnFrom = (line: number, holdsCurrent = true) => {
  // SAFETY: Only the file and the place of the block are read.
  const block = { index: 3, top: 0 } as Block;
  const stops: Stop[] = [1, 3].map((row) => ({ block, row, line: row + 1 }));
  const toChange = vi.fn<(index: number, change: number, isShown: boolean) => void>();
  const pickAgain = vi.fn<() => void>();
  const place = { page: 0, side: 'right' as const, line };
  const held = { place, offset: 0, top: line * rowHeight, index: 3, scroll: 0 };

  goOn({
    initial: { holdsCurrent },
    // SAFETY: Only the top is read, and only for a drawn page.
    node: { getBoundingClientRect: () => ({ top: 0 }) as DOMRect },
    mounted: new Map(),
    cache: { peek: () => text },
    spot: { checkHeld: () => held },
    stops: { all: () => stops, numberOf: (stop) => stops.indexOf(stop) },
    depths: { depthOf: ({ row }) => row * rowHeight },
    scrollPosition: () => 0,
    move: { pickAgain, toChange },
  })();

  return { change: toChange.mock.lastCall?.[1], isPicked: pickAgain.mock.calls.length > 0 };
};

test.for([
  ['the first line of a change', 3, 1],
  ['a line above any change', 0, 0],
  ['an unchanged line between two changes', 2, 1],
  ['a line below all changes', 5, 1],
] as const)('goes on with the closest change from %s', ([, line, change]) => {
  expect(goOnFrom(line)).toEqual({ change, isPicked: false });
});

test('goes on from the older version after a load, and not from the line on screen', () => {
  expect(goOnFrom(3, false)).toEqual({ change: undefined, isPicked: true });
});
