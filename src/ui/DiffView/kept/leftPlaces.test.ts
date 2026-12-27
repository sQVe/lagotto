import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { nothingKept } from './kept.ts';
import { leavePlace, leftPlace, watchStops } from './leftPlaces.ts';

const browser = new EventTarget();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', browser);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('says once that the reader stopped, also when the page closes before that', () => {
  const pane = new EventTarget();
  const stopped = vi.fn<() => void>();
  const stops = watchStops(pane, stopped);

  browser.dispatchEvent(new Event('beforeunload'));
  expect(stopped).not.toHaveBeenCalled();

  pane.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(200);
  pane.dispatchEvent(new Event('scroll'));
  vi.advanceTimersByTime(200);
  expect(stopped).not.toHaveBeenCalled();
  vi.advanceTimersByTime(200);
  expect(stopped).toHaveBeenCalledTimes(1);

  stops.wait();
  browser.dispatchEvent(new Event('beforeunload'));
  vi.runAllTimers();
  expect(stopped).toHaveBeenCalledTimes(2);

  stops.wait();
  stops.end();
  vi.runAllTimers();
  browser.dispatchEvent(new Event('beforeunload'));
  expect(stopped).toHaveBeenCalledTimes(2);
});

test('a file beside the diff keeps its place until another version is left', () => {
  leavePlace({ version: 0, path: 'a.ts' }, { ...nothingKept, picked: 1 });
  leavePlace({ version: 0, path: 'b.ts' }, { ...nothingKept, picked: 2 });

  expect(leftPlace({ version: 0, path: 'a.ts' })).toMatchObject({ picked: 1 });
  expect(leftPlace({ version: 0, path: 'b.ts' })).toMatchObject({ picked: 2 });
  expect(leftPlace({ version: 1, path: 'a.ts' })).toBeUndefined();

  leavePlace({ version: 1, path: 'b.ts' }, { ...nothingKept, picked: 3 });
  expect(leftPlace({ version: 0, path: 'a.ts' })).toBeUndefined();
  expect(leftPlace({ version: 1, path: 'a.ts' })).toBeUndefined();
  expect(leftPlace({ version: 1, path: 'b.ts' })).toMatchObject({ picked: 3 });
});
