import { afterEach, expect, test, vi } from 'vitest';

import { dragSpeed, scrollAtEdge } from './dragEdge.ts';

const pane = { top: 100, bottom: 900 };

test.each([
  ['in the middle', 500, 870, 0],
  ['near the bottom', 500, 888, 1],
  ['below the pane', 500, 1000, 1],
  ['near the top', 500, 112, -1],
  ['above the pane', 500, 0, -1],
  ['along the last line, where it started', 890, 893, 0],
  ['along the first line, where it started', 110, 107, 0],
  ['to the last pixel from the last line', 890, 899, 1],
  ['sideways from the last pixels', 899, 899, 0],
  ['sideways from the first pixels', 101, 101, 0],
])('a drag %s scrolls the right way', (_, from, y, direction) => {
  expect(Math.sign(dragSpeed(pane, from, y))).toBe(direction);
});

test('a drag scrolls faster further out, up to a limit', () => {
  const [near = 0, out = 0, far = 0, further = 0] = [885, 930, 2000, 3000].map((y) =>
    dragSpeed(pane, 500, y),
  );

  expect(near).toBeLessThan(out);
  expect(out).toBeLessThan(far);
  expect(further).toBe(far);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A drag in a pane whose text ends after some pixels. */
const startDrag = (isBound: boolean, end = Infinity) => {
  const page = new EventTarget();
  const frames: ((now: number) => void)[] = [];
  let from: { y: number; column: undefined } | undefined = { y: 500, column: undefined };
  let scrolled = 0;
  let time = performance.now();

  vi.stubGlobal('addEventListener', page.addEventListener.bind(page));
  vi.stubGlobal('document', { elementFromPoint: () => null });
  vi.stubGlobal('requestAnimationFrame', (draw: (now: number) => void) => frames.push(draw));

  const node = {
    clientWidth: 600,
    getBoundingClientRect: () => ({ left: 0, ...pane }),
    scrollBy: (_: number, by: number) => {
      scrolled += by;
    },
  };

  scrollAtEdge({
    // SAFETY: Only the place and the scrolling of the pane are used.
    node: node as unknown as HTMLElement,
    signal: new AbortController().signal,
    from: () => from,
    isBound: () => isBound,
    extend: () => scrolled < end,
  });

  return {
    moveTo(clientY: number): void {
      page.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 300, clientY }));
    },
    letGo(): void {
      from = undefined;
    },
    /** Draws the next frames, and says how far the pane has scrolled. */
    draw(count: number): number {
      for (let frame = 1; frame <= count; frame++) {
        time += 16;
        frames.shift()?.(time);
      }

      return scrolled;
    },
  };
};

test('the pane goes on scrolling while the pointer rests at the edge, until the reader lets go', () => {
  const drag = startDrag(false);

  drag.moveTo(500);
  expect(drag.draw(5)).toBe(0);
  drag.moveTo(899);

  const soon = drag.draw(5);
  const later = drag.draw(5);

  expect(soon).toBeGreaterThan(0);
  expect(later).toBeGreaterThan(soon);
  drag.letGo();
  expect(drag.draw(5)).toBe(later);
});

test('the pane stops where the only document ends that a selection can cover', () => {
  const drag = startDrag(true, 100);

  drag.moveTo(899);

  const end = drag.draw(100);

  expect(end).toBeGreaterThanOrEqual(100);
  expect(drag.draw(100)).toBe(end);
  expect(end).toBeLessThan(200);
});
