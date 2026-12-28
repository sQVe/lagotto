import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { KeptReview } from './kept/kept.ts';
import { swapVersions } from './versions.ts';
import type { Subject } from './versions.ts';

interface Given {
  readonly version: number;
  readonly act: 'visit' | 'comment' | 'fileComment';
  readonly sequence: number;
}

const start: Given = { version: 0, act: 'visit', sequence: 0 };
const newer: Given = { ...start, version: 1 };
const commenting: Given = { version: 1, act: 'comment', sequence: 1 };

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
const searchField = new FakeElement();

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
  page.activeElement = body;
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
  change: undefined,
};

/** The lines that the reader is at in the version that shows first. */
const subject: Subject = {
  file: { path: 'src/cart.ts', status: 'M', version: 'a' },
  covered: { lines: { old: [], new: [[5, 6]] }, under: 'new' },
};

/** Shows a version and draws a newer one, which takes over at `finish`. */
const load = (next = newer, readLines = async () => subject, before?: KeptReview) => {
  const pane = new FakeElement();
  const drawing = Promise.withResolvers<undefined>();
  /** What a comment was begun on, by version. */
  const begun: (readonly [number, Subject])[] = [];
  const shown: number[] = [];
  const closed = new Set<number>();
  let scrolled = 0;

  /** A pane out of sight has no lines that the reader can mean, so it only puts a comment off. */
  const draw = ({ version, sequence: performed }: Given, putOff: (file?: Subject) => void) => ({
    version,
    follow: ({ act, sequence }: Given) => {
      if (act === 'fileComment' && sequence !== performed) {
        putOff({ file: subject.file });
      }

      if (act === 'comment' && sequence !== performed) {
        putOff();
      }
    },
    subject: async () => {
      const about = version === 0 ? await readLines() : undefined;

      if (closed.has(version)) {
        throw new Error('Page evicted');
      }

      return about;
    },
    holdPlace: () => {
      const from = scrolled;

      return () => scrolled === from;
    },
    comment: (about: Subject) => {
      begun.push([version, about]);
    },
    leave: () => kept,
    keep: () => kept,
    ready: () => (version === 0 ? Promise.resolve() : drawing.promise),
    show: () => {
      shown.push(version);
    },
    writing: () => ({ texts: new Map() }),
    attaching: () => undefined,
    findPage: () => Promise.resolve(undefined),
    write: () => {},
    hasComment: () => false,
    hasFocus: () => true,
    focus: () => {
      if (shown.includes(version)) {
        page.activeElement = pane;
      }
    },
    close: () => {
      closed.add(version);
    },
  });

  const versions = swapVersions<Given>(draw, start, before);

  versions.follow(next);

  const finish = async () => {
    drawing.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
  };

  const scroll = () => {
    scrolled += 100;
  };

  return { pane, begun, shown, versions, finish, scroll };
};

test('a comment asked for while a newer version draws starts there, on the lines on screen', async () => {
  const { begun, versions, finish } = load();

  versions.follow(commenting);
  expect(reaches('v')).toBe(false);
  expect(begun).toEqual([]);

  await finish();
  expect(begun).toEqual([[1, subject]]);
});

test('a file comment waits for the new pane and needs no lines', async () => {
  const { begun, finish } = load({ ...commenting, act: 'fileComment' });
  expect(begun).toEqual([]);
  await finish();
  expect(begun).toEqual([[1, { file: subject.file }]]);
});

test('a comment that was put off starts only once', async () => {
  const { begun, versions, finish } = load();

  versions.follow(commenting);
  await finish();
  versions.follow({ ...commenting, version: 2 });
  await finish();

  expect(begun).toEqual([[1, subject]]);
});

test('a comment asked for just as a newer version comes starts there', async () => {
  const { begun, finish } = load(commenting);

  expect(reaches('v')).toBe(false);
  await finish();
  expect(begun).toEqual([[1, subject]]);
});

const ways: Record<string, (loading: ReturnType<typeof load>) => void> = {
  'goes to another file': ({ versions }) => {
    versions.follow({ version: 1, act: 'visit', sequence: 2 });
  },
  'scrolls away': ({ scroll }) => {
    scroll();
  },
  'goes to the search field': () => {
    page.activeElement = searchField;
  },
};

test.for(Object.entries(ways))(
  'a comment that was put off does not start when the reader %s first',
  async ([, leave]) => {
    const loading = load();

    loading.versions.follow(commenting);
    leave(loading);
    await loading.finish();

    expect(loading.begun).toEqual([]);
  },
);

test('a comment that was put off starts after its lines are read', async () => {
  const reading = Promise.withResolvers<Subject>();
  const { begun, versions, finish } = load(newer, () => reading.promise);

  versions.follow(commenting);
  await finish();
  reading.resolve(subject);
  await vi.advanceTimersByTimeAsync(0);

  expect(begun).toEqual([[1, subject]]);
});

test('a comment asked for again while its lines are read starts on the lines of the last time', async () => {
  const reading = Promise.withResolvers<Subject>();

  const last: Subject = {
    ...subject,
    covered: { lines: { old: [], new: [[9, 9]] }, under: 'new' },
  };

  const reads = [reading.promise, Promise.resolve(last)];
  const { begun, versions, finish } = load(newer, async () => reads.shift() ?? subject);

  versions.follow(commenting);
  await finish();
  versions.follow({ ...commenting, sequence: 2 });
  reading.resolve(subject);
  await vi.advanceTimersByTimeAsync(0);

  expect(begun).toEqual([[1, last]]);
});

test('a comment on lines that cannot be read does not start, and the newer version shows', async () => {
  const { begun, shown, versions, finish } = load(newer, () =>
    Promise.reject(new Error('The page cannot be read')),
  );

  versions.follow(commenting);
  await finish();

  expect(begun).toEqual([]);
  expect(shown).toEqual([1]);
});

test('a load that nobody comments in starts no comment and leaves the hotkeys alone', async () => {
  const { begun, finish } = load();

  await finish();
  expect(begun).toEqual([]);
  expect(reaches('v')).toBe(true);
});

test('the restored diff takes focus when it becomes visible', async () => {
  const { pane } = load(start, undefined, kept);
  await vi.advanceTimersByTimeAsync(0);
  expect(page.activeElement).toBe(pane);
});

test('the restored diff leaves focus in a field entered while it loads', async () => {
  load(start, undefined, kept);
  page.activeElement = searchField;
  await vi.advanceTimersByTimeAsync(0);
  expect(page.activeElement).toBe(searchField);
});
