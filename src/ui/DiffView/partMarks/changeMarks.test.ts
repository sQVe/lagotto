import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { Block } from '../layout/reviewLayout.ts';
import type { Mounted } from '../mounted.ts';
import { changeMarks } from './changeMarks.ts';

beforeEach(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ append: () => {}, setAttribute: () => {} }),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const pane = () => Object.assign(new EventTarget(), { append: () => {} }) as unknown as HTMLElement;

/** What only files with moved lines need. */
const unmoved = {
  node: pane(),
  blocks: () => [],
  rowHeight: () => 20,
  jump: () => ({ toLine: () => {} }),
};

/** What the row of a file without lines to show, such as a binary file, is marked with. */
const markedWith = (isFileViewed: boolean, drawn?: { readonly querySelectorAll: () => [] }) => {
  const attributes = new Set<string>();

  const element = {
    toggleAttribute: (name: string, isOn: boolean) => {
      attributes[isOn ? 'add' : 'delete'](name);
    },
    querySelector: () => (drawn ? { shadowRoot: drawn } : null),
  };

  const item = {
    block: { top: 0, height: 19, index: 0, page: 0, file: {} },
    element,
  } as unknown as Mounted;

  changeMarks({
    signal: new AbortController().signal,
    canvas: pane(),
    mounted: new Map([[0, item]]),
    marks: { endOf: () => undefined, isViewed: () => false, viewed: () => ({ old: [], new: [] }) },
    stops: { after: () => undefined },
    depths: { bottomOf: () => 0, depthOf: () => 0, isUnwrapped: () => true },
    ...unmoved,
    layout: () => 'unified',
    drawing: () => ({ connected: false }),
    isFileViewed: () => isFileViewed,
    isDrawing: () => false,
  }).show([item], undefined);

  return Array.from(attributes);
};

it('marks a file without lines as viewed only with the file', () => {
  expect(markedWith(true)).toEqual(['data-viewed']);
  expect(markedWith(false)).toEqual([]);
});

it('leaves the marks of drawn code to its lines', () => {
  expect(markedWith(true, { querySelectorAll: () => [] })).toEqual([]);
});

/** Shows a change on a drawn page, and says whether it has a frame and how often its bands are drawn. */
const showChange = (connected: boolean) => {
  const made: { hidden?: boolean; style: object }[] = [];
  const appendBands = vi.fn<(bands: unknown) => void>();

  vi.stubGlobal('document', {
    createElement: () => {
      const element = { append: () => {}, setAttribute: () => {}, style: {} };

      made.push(element);

      return element;
    },
    createElementNS: () => ({ append: () => {}, setAttribute: () => {} }),
  });

  const column = { getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, width: 100 }) };

  const drawn = {
    host: { ...column, isConnected: true },
    append: appendBands,
    querySelector: (selector: string) => (selector === '.bands' ? null : column),
    querySelectorAll: () => [],
  };

  const block = { top: 0, height: 100, index: 0, page: 0, rows: 5, file: {} } as Block;

  const element = {
    toggleAttribute: () => {},
    querySelector: () => ({ shadowRoot: drawn }),
  };

  const item = { block, element, top: 0 } as unknown as Mounted;
  const stop = { block, row: 1, line: 2 };

  const { show, renew } = changeMarks({
    signal: new AbortController().signal,
    canvas: pane(),
    mounted: new Map([[0, item]]),
    marks: {
      endOf: () => ({ block, row: 2 }),
      isViewed: () => false,
      viewed: () => ({ old: [], new: [] }),
    },
    stops: { after: () => undefined },
    depths: {
      bottomOf: ({ row }) => (row + 1) * 20,
      depthOf: ({ row }) => row * 20,
      isUnwrapped: () => true,
    },
    ...unmoved,
    layout: () => 'split',
    drawing: () => ({ connected }),
    isFileViewed: () => false,
    isDrawing: () => false,
  });

  return {
    renew,
    show: () => {
      show([item], stop);
    },
    isFramed: () => made.some(({ hidden }) => hidden === false),
    timesDrawn: () => appendBands.mock.calls.length,
  };
};

it('shows the current change with a frame, or with its band in connected columns', () => {
  const [apart, connected] = [showChange(false), showChange(true)];

  apart.show();
  connected.show();

  expect([apart.isFramed(), apart.timesDrawn()]).toEqual([true, 0]);
  expect([connected.isFramed(), connected.timesDrawn()]).toEqual([false, 1]);
});

it('draws bands again only when the marks are others', () => {
  const { show, renew, timesDrawn } = showChange(true);

  show();
  show();
  expect(timesDrawn()).toBe(1);

  renew();
  show();
  expect(timesDrawn()).toBe(2);
});
