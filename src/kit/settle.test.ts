import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { afterResize } from './settle.ts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const watch = () => {
  const input = new EventTarget();
  const controller = new AbortController();
  const action = vi.fn<() => void>();
  const resized = afterResize(input, controller.signal, action);

  return { input, controller, action, resized };
};

test('acts once, after the window has stopped changing', () => {
  const { action, resized } = watch();

  for (let step = 0; step < 20; step++) {
    resized();
    vi.advanceTimersByTime(50);
  }

  expect(action).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(action).toHaveBeenCalledTimes(1);
});

test.for(['pointerup', 'pointercancel', 'blur'])(
  'waits through a pause in a drag until %s',
  (end) => {
    const { input, action, resized } = watch();

    input.dispatchEvent(new Event('pointerdown'));
    resized();
    vi.advanceTimersByTime(5000);
    expect(action).not.toHaveBeenCalled();
    input.dispatchEvent(new Event(end));
    vi.advanceTimersByTime(1000);
    expect(action).toHaveBeenCalledTimes(1);
  },
);

test('does nothing for a click without a resize, or once closed', () => {
  const { input, controller, action, resized } = watch();

  input.dispatchEvent(new Event('pointerdown'));
  input.dispatchEvent(new Event('pointerup'));
  vi.advanceTimersByTime(1000);
  resized();
  controller.abort();
  vi.advanceTimersByTime(1000);
  expect(action).not.toHaveBeenCalled();
});
