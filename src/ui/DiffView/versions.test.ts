import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { KeptReview } from './kept/kept.ts';
import { swapVersions } from './versions.ts';
import type { Subject } from './versions.ts';

interface Given {
  readonly version: number;
  /** Whether the reader just asked for a comment. */
  readonly asks?: boolean;
}

/** An element outside every field and dialog. */
class FakeElement extends EventTarget {
  matches(): boolean {
    return false;
  }

  closest(): null {
    return null;
  }
}

const keyboard = new EventTarget();
const body = new FakeElement();
const page = { body, activeElement: body, querySelector: () => null };

const reportError = (error: unknown) => {
  throw error;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('reportError', reportError);
  vi.stubGlobal('Element', FakeElement);
  vi.stubGlobal('document', page);
  vi.stubGlobal('addEventListener', keyboard.addEventListener.bind(keyboard));
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Presses a key and tells whether a hotkey would hear it. */
const reaches = (key: string) => {
  const keys = { key, ctrlKey: false, metaKey: false, composedPath: () => [body] };
  const event = Object.assign(new Event('keydown', { cancelable: true }), keys);

  keyboard.dispatchEvent(event);

  return !event.defaultPrevented;
};

const kept: KeptReview = {
  place: undefined,
  picked: undefined,
  rendered: new Map(),
  opened: new Map(),
  openedRows: new Map(),
  sameBase: new Set(),
};

/** The lines that the reader is at in the version that shows first. */
const subject: Subject = {
  file: { path: 'src/cart.ts', status: 'M', version: 'a' },
  covered: { lines: { old: [], new: [[5, 6]] }, under: 'new' },
};

/** Shows a version and draws a newer one, which takes over at `finish`. */
const load = () => {
  const drawing = Promise.withResolvers<undefined>();
  /** What a comment was begun on, by version. */
  const begun: (readonly [number, Subject])[] = [];

  /** A pane out of sight has no lines that the reader can mean, so it only puts a comment off. */
  const draw = ({ version }: Given, putOff: () => void) => ({
    version,
    follow: ({ asks = false }: Given) => {
      if (asks) {
        putOff();
      }
    },
    subject: async () => (version === 0 ? subject : undefined),
    comment: (about: Subject) => {
      begun.push([version, about]);
    },
    leave: () => kept,
    keep: () => kept,
    ready: () => (version === 0 ? Promise.resolve() : drawing.promise),
    show: () => {},
    writing: () => ({ texts: new Map() }),
    attaching: () => undefined,
    findPage: () => Promise.resolve(undefined),
    write: () => {},
    hasComment: () => false,
    hasFocus: () => true,
    focus: () => {},
    close: () => {},
  });

  const versions = swapVersions<Given>(draw, { version: 0 });

  versions.follow({ version: 1 });

  const finish = async () => {
    drawing.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
  };

  return { begun, versions, finish };
};

test('a comment asked for while a newer version draws starts there, on the lines on screen', async () => {
  const { begun, versions, finish } = load();

  versions.follow({ version: 1, asks: true });
  expect(reaches('v')).toBe(false);
  expect(begun).toEqual([]);

  await finish();
  expect(begun).toEqual([[1, subject]]);
});

test('a comment that was put off starts only once', async () => {
  const { begun, versions, finish } = load();

  versions.follow({ version: 1, asks: true });
  await finish();
  versions.follow({ version: 2 });
  await finish();

  expect(begun).toEqual([[1, subject]]);
});

test('a load that nobody comments in starts no comment and leaves the hotkeys alone', async () => {
  const { begun, finish } = load();

  await finish();
  expect(begun).toEqual([]);
  expect(reaches('v')).toBe(true);
});
