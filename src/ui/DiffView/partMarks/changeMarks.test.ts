import { afterEach, beforeEach, expect, it, vi } from 'vitest';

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
    canvas: { append: () => {} } as unknown as HTMLElement,
    mounted: new Map([[0, item]]),
    marks: { endOf: () => undefined, isViewed: () => false, viewed: () => ({ old: [], new: [] }) },
    stops: { after: () => undefined },
    depths: { bottomOf: () => 0, depthOf: () => 0, isUnwrapped: () => true },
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
