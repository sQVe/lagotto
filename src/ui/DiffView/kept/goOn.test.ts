import { afterEach, expect, test, vi } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import type { Stop } from '../layout/stops.ts';
import type { Mounted } from '../mounted.ts';
import type { Row } from '../prose/markdown.ts';
import { goOn } from './goOn.ts';

const text = '@@ -1,4 +1,6 @@\n one\n+two\n three\n+four\n five\n six\n';

const rowHeight = 20;

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Goes on from a line of the new version, where the changes are on its second and fourth row. */
const goOnFrom = (line: number, holdsCurrent = true, findsChange = false, rows = [1, 3]) => {
  // SAFETY: Only the file and the place of the block are read.
  const block = { index: 3, top: 0 } as Block;
  const stops: Stop[] = rows.map((row) => ({ block, row, line: row + 1 }));
  const toChange = vi.fn<(index: number, change: number, isShown: boolean) => void>();
  const pickAgain = vi.fn<() => void>();
  const place = { page: 0, side: 'right' as const, line };
  const held = { place, offset: 0, top: line * rowHeight, index: 3, scroll: 0 };

  goOn({
    initial: { holdsCurrent, kept: { findsChange } },
    // SAFETY: Only the top is read, and only for a drawn page.
    node: { getBoundingClientRect: () => ({ top: 0 }) as DOMRect },
    mounted: new Map(),
    cache: { peek: () => text },
    blocks: () => [],
    spot: { checkHeld: () => held, returned: undefined },
    stops: { all: () => stops, numberOf: (stop) => stops.indexOf(stop) },
    depths: { depthOf: ({ row }) => row * rowHeight, isLevel: () => true },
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

test('goes on with the closest change above or below when the diff is another one', () => {
  expect(goOnFrom(2, false, true, [1, 5])).toEqual({ change: 0, isPicked: false });
  expect(goOnFrom(4, false, true, [0, 5])).toEqual({ change: 1, isPicked: false });
  // This line is far inside the first one.
  expect(goOnFrom(3, false, true, [0, 4])).toEqual({ change: 0, isPicked: false });
});

test.for([
  ['the second row of a change', 1, 0],
  ['an unchanged row after it', 2, 1],
] as const)('goes on with the closest change from %s in a document', ([, at, change]) => {
  const rows = [true, true, false, true].map((changed, start): Row => ({
    start,
    end: start + 1,
    style: 'p',
    raw: '',
    parts: [],
    page: 0,
    editPages: [],
    changed,
    hidden: false,
  }));

  // SAFETY: Only the file, the place and the row of a block are read.
  const blocks = rows.map((row, place) => ({ index: 3, top: place * rowHeight, row }) as Block);
  const starts = [blocks[0], blocks[3]].flatMap((block) => block ?? []);
  const stops = starts.map((block): Stop => ({ block, row: 0, line: 1 }));
  const toChange = vi.fn<(index: number, change: number, isShown: boolean) => void>();

  goOn({
    initial: { holdsCurrent: true },
    // SAFETY: Only the top is read, and only for a drawn page.
    node: { getBoundingClientRect: () => ({ top: 0 }) as DOMRect },
    mounted: new Map(),
    cache: { peek: () => undefined },
    blocks: () => blocks,
    spot: { checkHeld: () => undefined, returned: rows[at] },
    stops: { all: () => stops, numberOf: (stop) => stops.indexOf(stop) },
    depths: { depthOf: () => 0, isLevel: () => true },
    scrollPosition: () => 0,
    move: { pickAgain: vi.fn<() => void>(), toChange },
  })();

  expect(toChange.mock.lastCall).toEqual([3, change, false]);
});

test.for([
  ['a changed line', 1, 0],
  ['the first line of a later change', 3, 1],
  ['an unchanged line between two changes', 2, 1],
] as const)('goes on by the row of %s when a later change is higher', ([, line, change]) => {
  class FakeRoot {
    readonly lines = Array.from({ length: 6 }, (_, row) => ({
      dataset: { lineIndex: `${row},${row}` },
      getRootNode: () => this,
      getBoundingClientRect: () => ({ top: row * rowHeight }),
    }));

    querySelectorAll() {
      return this.lines;
    }
  }

  vi.stubGlobal('ShadowRoot', FakeRoot);

  const block = { index: 3, page: 0, top: 0, rows: 6 } as Block;
  const stops = [1, 3].map((row): Stop => ({ block, row, line: row + 1 }));
  const toChange = vi.fn<(index: number, change: number, isShown: boolean) => void>();
  const element = { querySelector: () => ({ shadowRoot: new FakeRoot() }) };
  const place = { page: 0, side: 'right' as const, line };
  const held = { place, offset: 0, top: line * rowHeight, index: 3, scroll: 0 };

  goOn({
    initial: { holdsCurrent: true },
    // SAFETY: Only the top is read.
    node: { getBoundingClientRect: () => ({ top: 0 }) as DOMRect },
    // SAFETY: Only the drawn page is read from it.
    mounted: new Map([[0, { block, element } as unknown as Mounted]]),
    cache: { peek: () => text },
    blocks: () => [block],
    spot: { checkHeld: () => held, returned: undefined },
    stops: { all: () => stops, numberOf: (stop) => stops.indexOf(stop) },
    // The second change only removes lines, which are at the top of the other column.
    depths: { depthOf: ({ row }) => (row === 3 ? 0 : row * rowHeight), isLevel: () => false },
    scrollPosition: () => 0,
    move: { pickAgain: () => undefined, toChange },
  })();

  expect(toChange.mock.lastCall?.[1]).toBe(change);
});
