import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import type { Stop } from '../layout/stops.ts';
import { changeFrame } from './changeFrame.ts';

const rowHeight = 20;

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: () => {
      const element = {
        style: {},
        hidden: false,
        children: [] as unknown[],
        append: (child: unknown) => element.children.push(child),
        setAttribute: () => {},
      };

      return element;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A page of ten lines. */
const pageAt = (page: number) =>
  ({ page, index: 0, top: 1000 + page * 200, height: 200, rows: 10, file: {} }) as Block;

const pages = [0, 1, 2].map(pageAt);

const stopAt = (page: number, row: number): Stop => ({ block: pageAt(page), row, line: 1 });

/** Frames a change with only some of the pages drawn, on a canvas that starts 900 further down. */
const framed = (
  stop: Stop | undefined,
  end: Stop | undefined,
  drawn: readonly number[],
  next?: Stop,
) => {
  let place: HTMLElement | undefined;

  const items = pages
    .filter(({ page }) => drawn.includes(page))
    .map((block) => [block.page, { block, top: block.top - 900 } as never] as const);

  const mounted = new Map(items);

  changeFrame({
    canvas: {
      append: (added: HTMLElement) => {
        place = added;
      },
    } as unknown as HTMLElement,
    mounted,
    marks: { endOf: () => end },
    stops: { after: () => next },
    depths: {
      depthOf: ({ row }) => row * rowHeight,
      bottomOf: ({ row }) => (row + 1) * rowHeight,
    },
  }).place(stop);

  const [frame] = Array.from(place?.children ?? []) as HTMLElement[];

  return frame?.hidden === false
    ? [place?.style.top, frame.style.top, frame.style.height]
    : undefined;
};

test('goes around a change from its first line to its last one', () => {
  expect(framed(stopAt(0, 2), stopAt(0, 4), [0, 1, 2])).toEqual(['100px', '40px', '60px']);
});

test('goes on over the pages of a long change', () => {
  expect(framed(stopAt(0, 8), stopAt(2, 0), [0, 1, 2])).toEqual(['100px', '160px', '260px']);
});

test('goes no further than what is drawn of a change', () => {
  expect(framed(stopAt(0, 8), stopAt(2, 0), [1])).toEqual(['500px', '-200px', '200px']);
  expect(framed(stopAt(0, 8), undefined, [0, 1])).toEqual(['100px', '160px', '240px']);
});

test('stops before the next change while its own end is not read', () => {
  expect(framed(stopAt(0, 8), undefined, [0, 1], stopAt(1, 3))).toEqual([
    '100px',
    '160px',
    '100px',
  ]);
});

test('is gone when the change is not drawn, or there is none', () => {
  expect(framed(stopAt(0, 2), stopAt(0, 4), [2])).toBeUndefined();
  expect(framed(undefined, undefined, [0])).toBeUndefined();
});
