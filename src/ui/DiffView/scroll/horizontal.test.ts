import { expect, test } from 'vitest';

import { horizontal } from './horizontal.ts';

const fakeColumn = (scrollWidth: number, clientWidth: number) => {
  const target = new EventTarget();
  let scrollLeftValue = 0;
  let reads = 0;
  let writes = 0;

  const element = Object.defineProperties(target, {
    scrollWidth: { value: scrollWidth, configurable: true },
    clientWidth: { value: clientWidth, configurable: true },
    scrollLeft: {
      get: () => {
        reads++;

        return scrollLeftValue;
      },
      set: (value: number) => {
        writes++;
        const maximum = Math.max(0, scrollWidth - clientWidth);

        scrollLeftValue = Math.max(0, Math.min(maximum, value));
      },
    },
  });

  // SAFETY: horizontal only accesses EventTarget, scrollLeft, scrollWidth, and clientWidth.
  return {
    element: element as unknown as HTMLElement,
    counts: () => ({ reads, writes }),
    setRaw: (value: number) => {
      scrollLeftValue = value;
    },
    getRaw: () => scrollLeftValue,
  };
};

test('skips reading or writing scrollLeft for a first-time zero-offset column', () => {
  const pan = horizontal();
  const column = fakeColumn(600, 300);
  const controller = new AbortController();

  pan(column.element, '0:left', controller.signal);
  expect(column.counts()).toEqual({ reads: 0, writes: 0 });
  controller.abort();
});

test('restores a reused column offset after its previous scrollLeft was clamped', () => {
  const pan = horizontal();
  const column = fakeColumn(600, 300);
  const first = new AbortController();

  pan(column.element, '0:left', first.signal);
  column.setRaw(140);
  column.element.dispatchEvent(new Event('scroll'));
  first.abort();

  // Simulate a recycled slot whose DOM scrollLeft was reset to 0 while detached.
  column.setRaw(0);

  const second = new AbortController();

  pan(column.element, '0:left', second.signal);
  expect(column.getRaw()).toBe(140);

  // Remounting the same element in a zero-offset group also resets its old scrollLeft.
  second.abort();
  const third = new AbortController();

  pan(column.element, '1:left', third.signal);
  expect(column.getRaw()).toBe(0);
  third.abort();
});
