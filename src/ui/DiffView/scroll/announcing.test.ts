import { expect, test } from 'vitest';

import { announcing } from './announcing.ts';

const announce = () => {
  const told: number[] = [];
  const root = { dataset: { waiting: '' } } as unknown as HTMLElement;

  const tells = announcing({
    root,
    mounted: new Map(),
    spot: { chosen: undefined },
    reading: { chosen: () => undefined, now: () => undefined },
    changes: { show: () => undefined },
    report: {
      active: (index) => {
        told.push(index);
      },
      reached: () => undefined,
    },
  });

  return { tells, told };
};

test('tells the last file once the review is on screen', () => {
  const { tells, told } = announce();

  tells.tellFile(1);
  tells.tellFile(2);
  expect(told).toEqual([]);

  tells.release();
  expect(told).toEqual([2]);
});

test('tells no file when all were left out before the review is on screen', () => {
  const { tells, told } = announce();

  tells.tellFile(1);
  tells.forget();
  tells.release();

  expect(told).toEqual([]);
});
