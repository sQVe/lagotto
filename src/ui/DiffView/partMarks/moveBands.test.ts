import { afterEach, expect, test, vi } from 'vitest';

import { apart, watchBands } from './moveBands.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('puts a label below another one that is in its place', () => {
  const labels = [{ top: 100 }, { top: 40 }, { top: 40 }, { top: 50 }];

  expect(apart(labels, 20)).toEqual([{ top: 40 }, { top: 60 }, { top: 80 }, { top: 100 }]);
});

const band = (tip: string, from: number, to: number) => ({
  dataset: { tip },
  ownerSVGElement: { getBoundingClientRect: () => ({ left: 100, top: 0 }) },
  isPointInFill: ({ x }: { x: number }) => x >= from && x < to,
});

const pane = () => Object.assign(new EventTarget(), { dataset: {} });

test('says what the upper of two crossing bands is, until the pointer or the code moves', () => {
  vi.stubGlobal(
    'DOMPoint',
    class {
      readonly x: number;

      constructor(x: number) {
        this.x = x;
      }
    },
  );

  const bands = [band('first', 0, 20), band('second', 10, 30)];
  const layer = { querySelectorAll: () => bands } as unknown as HTMLElement;
  const [node, canvas] = [pane(), pane()] as unknown as [HTMLElement, HTMLElement];

  watchBands({ signal: new AbortController().signal, node, canvas }, layer);

  const tipAt = (clientX: number) => {
    canvas.dispatchEvent(Object.assign(new Event('pointermove'), { clientX, clientY: 0 }));

    return canvas.dataset.tip;
  };

  expect([105, 115, 135].map(tipAt)).toEqual(['first', 'second', undefined]);

  tipAt(105);
  node.dispatchEvent(new Event('scroll'));

  expect(canvas.dataset.tip).toBeUndefined();
});
