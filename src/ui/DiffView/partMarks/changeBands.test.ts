import { afterEach, expect, test, vi } from 'vitest';

import {
  changeBands,
  cutsIn,
  outlined,
  stretchesIn,
  withNeck,
  withoutMoves,
} from './changeBands.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

const line = (row: number, type: string, ...marks: readonly string[]) => ({
  row,
  element: {
    dataset: { lineType: type },
    hasAttribute: (name: string) => marks.includes(name),
  } as unknown as HTMLElement,
});

const removed = 'change-deletion';
const added = 'change-addition';

test('old and new lines on rows below each other share a band', () => {
  const left = [line(0, 'context'), line(1, removed)];
  const right = [line(0, 'context'), line(1, added), line(2, added)];

  expect(stretchesIn({ left, right })).toMatchObject([
    { from: 1, to: 2, isOld: true, isNew: true },
  ]);
});

test('changes with unchanged lines between them have a band each', () => {
  const right = [line(0, added), line(1, 'context'), line(2, added)];

  expect(stretchesIn({ left: [line(1, 'context')], right })).toMatchObject([
    { from: 0, to: 0, isOld: false, isNew: true },
    { from: 2, to: 2, isOld: false, isNew: true },
  ]);
});

test('a change has another band from where its lines are viewed or current', () => {
  const right = [
    line(0, added, 'data-viewed'),
    line(1, added, 'data-current'),
    line(2, added, 'data-current'),
  ];

  expect(stretchesIn({ left: [], right })).toMatchObject([
    { from: 0, to: 0, isViewed: true, isCurrent: false },
    { from: 1, to: 2, isViewed: false, isCurrent: true },
  ]);
});

test('lines that moved share no band with what is beside them', () => {
  const left = [line(0, removed, 'data-move'), line(1, removed)];
  const right = [line(0, added), line(1, added, 'data-move')];

  expect(stretchesIn(withoutMoves({ left, right }))).toMatchObject([
    { from: 0, to: 1, isOld: true, isNew: true },
  ]);

  expect(stretchesIn(withoutMoves({ left: left.slice(0, 1), right: right.slice(1) }))).toEqual([]);
});

test('a band ends where lines between its own ones moved', () => {
  const left = [line(0, removed), line(1, removed, 'data-move'), line(2, removed)];
  const columns = { left, right: [line(0, added), line(1, added), line(2, added)] };

  expect(stretchesIn(withoutMoves(columns), cutsIn(columns))).toMatchObject([
    { from: 0, to: 1, isOld: true, isNew: true },
    { from: 2, to: 2, isOld: true, isNew: true },
  ]);
});

test('a row is viewed only when both of its lines are', () => {
  const left = [line(0, removed, 'data-viewed')];

  expect(stretchesIn({ left, right: [line(0, added)] })).toMatchObject([{ isViewed: false }]);
});

test('an unchanged line that is current for its comment is no change', () => {
  const both = [line(0, 'context', 'data-current')];

  expect(stretchesIn({ left: both, right: both })).toMatchObject([
    { from: 0, to: 0, isOld: false, isNew: false, isCurrent: true },
  ]);
});

test.for([
  ['below its line when the lines start level with it', 40, { top: 40, bottom: 42 }, 40.5],
  ['above its line when the lines end there', 100, { top: 98, bottom: 100 }, 99.5],
] as const)('a band ends %s in an empty column', ([, place, neck, middle]) => {
  const empty = { top: place, bottom: place };
  const beside = { top: 40, bottom: 100 };

  expect(withNeck(empty, beside)).toEqual(neck);
  expect(outlined(empty, beside)).toEqual({ top: middle, bottom: middle });
});

test('the outline stays inside the lines that it goes around', () => {
  const lines = { top: 40, bottom: 100 };

  expect(withNeck(lines, lines)).toEqual(lines);
  expect(outlined(lines, lines)).toEqual({ top: 40.5, bottom: 99.5 });
});

test('a page whose lines moved is told about, and a page that is gone is not', () => {
  class FakeRoot {
    readonly host;

    constructor(isConnected: boolean) {
      this.host = { isConnected };
    }

    querySelector() {
      return null;
    }

    querySelectorAll() {
      return [{ getRootNode: () => this }];
    }
  }

  let resize: ((entries: readonly { target: unknown }[]) => void) | undefined;

  vi.stubGlobal('ShadowRoot', FakeRoot);

  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: NonNullable<typeof resize>) {
        resize = callback;
      }

      observe() {}

      unobserve() {}
    },
  );

  vi.stubGlobal(
    'MutationObserver',
    class {
      observe() {}
    },
  );

  const [shown, gone] = [new FakeRoot(true), new FakeRoot(true)];
  const moved = vi.fn<(root: ShadowRoot) => void>();
  const { expect: wait, draw } = changeBands(new AbortController().signal, moved);

  for (const root of [shown, gone]) {
    wait(root as unknown as ShadowRoot);
  }

  draw();
  gone.host.isConnected = false;
  resize?.([shown, gone].flatMap((root) => root.querySelectorAll().map((target) => ({ target }))));

  expect(moved.mock.calls).toEqual([[shown]]);
});
