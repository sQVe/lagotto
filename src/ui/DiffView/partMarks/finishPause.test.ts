import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { finishPause, pauseLength, reactionTime } from './finishPause.ts';

class FakeKey extends Event {
  readonly key: string;

  constructor(key: string) {
    super('keydown');
    this.key = key;
  }

  getModifierState(): boolean {
    return false;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('KeyboardEvent', FakeKey);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Starts a pause, and says how it ended once it has. */
const start = () => {
  const page = new EventTarget();
  const closing = new AbortController();
  const pause = finishPause(page, closing.signal);
  const ended = vi.fn<(goesOn: boolean) => void>();

  const wait = async () => {
    ended(await pause.wait());
  };

  const waited = wait();

  return { page, closing, pause, ended, waited };
};

test('goes on after a moment, and not before', async () => {
  const { ended } = start();

  await vi.advanceTimersByTimeAsync(pauseLength - 1);
  expect(ended).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  expect(ended).toHaveBeenCalledExactlyOnceWith(true);
});

test.for([
  ['a key', () => new FakeKey('k')],
  ['a click', () => new Event('pointerdown')],
  ['a scroll', () => new Event('wheel')],
] as const)('stays after %s, also once the time is up', async ([, event]) => {
  const { page, ended } = start();

  page.dispatchEvent(event());
  await vi.advanceTimersByTimeAsync(2 * pauseLength);
  expect(ended).toHaveBeenCalledExactlyOnceWith(false);
});

test.for([' ', 'Shift', 'Control'])('goes on while the reader holds “%s”', async (key) => {
  const { page, ended } = start();

  page.dispatchEvent(new FakeKey(key));
  await vi.advanceTimersByTimeAsync(pauseLength);
  expect(ended).toHaveBeenCalledExactlyOnceWith(true);
});

test('another press of Space ends the pause at once, and only that one', async () => {
  const { pause, ended, waited } = start();

  expect(pause.press()).toBe(true);
  await waited;
  expect(ended).toHaveBeenCalledExactlyOnceWith(true);
  expect(pause.press()).toBe(false);
});

test('a pane that is gone already never goes on', async () => {
  const gone = finishPause(new EventTarget(), AbortSignal.abort());

  await expect(gone.wait()).resolves.toBe(false);
  expect(gone.press()).toBe(false);
});

test('a press just after the pause is for going on too, and later ones are not', async () => {
  const { pause } = start();

  await vi.advanceTimersByTimeAsync(pauseLength + reactionTime - 1);
  expect(pause.press()).toBe(true);
  expect(pause.press()).toBe(false);
});

test('a press that comes late is for the next file', async () => {
  const { pause } = start();

  await vi.advanceTimersByTimeAsync(pauseLength + reactionTime);
  expect(pause.press()).toBe(false);
});

test('a press after another key is for where that key went', async () => {
  const { page, pause } = start();

  await vi.advanceTimersByTimeAsync(pauseLength);
  page.dispatchEvent(new FakeKey('j'));
  expect(pause.press()).toBe(false);
});

test('goes nowhere once the review is closed', async () => {
  const { closing, ended } = start();

  closing.abort();
  await vi.advanceTimersByTimeAsync(pauseLength);
  expect(ended).toHaveBeenCalledExactlyOnceWith(false);
});
