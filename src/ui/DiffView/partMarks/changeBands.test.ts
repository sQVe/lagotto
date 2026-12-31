import { expect, test } from 'vitest';

import { stretchesIn } from './changeBands.ts';

const line = (row: number, type: string, ...marks: readonly string[]) => ({
  row,
  element: {
    dataset: { lineType: type },
    hasAttribute: (name: string) => marks.includes(name),
  } as unknown as HTMLElement,
});

const removed = 'change-deletion';
const added = 'change-addition';

test('old and new lines on rows below each other share a band', () => {
  const left = [line(0, 'context'), line(1, removed)];
  const right = [line(0, 'context'), line(1, added), line(2, added)];

  expect(stretchesIn({ left, right })).toMatchObject([
    { from: 1, to: 2, isOld: true, isNew: true },
  ]);
});

test('changes with unchanged lines between them have a band each', () => {
  const right = [line(0, added), line(1, 'context'), line(2, added)];

  expect(stretchesIn({ left: [line(1, 'context')], right })).toMatchObject([
    { from: 0, to: 0, isOld: false, isNew: true },
    { from: 2, to: 2, isOld: false, isNew: true },
  ]);
});

test('a change has another band from where its lines are viewed or current', () => {
  const right = [
    line(0, added, 'data-viewed'),
    line(1, added, 'data-current'),
    line(2, added, 'data-current'),
  ];

  expect(stretchesIn({ left: [], right })).toMatchObject([
    { from: 0, to: 0, isViewed: true, isCurrent: false },
    { from: 1, to: 2, isViewed: false, isCurrent: true },
  ]);
});

test('a row is viewed only when both of its lines are', () => {
  const left = [line(0, removed, 'data-viewed')];

  expect(stretchesIn({ left, right: [line(0, added)] })).toMatchObject([{ isViewed: false }]);
});

test('an unchanged line that is current for its comment is no change', () => {
  const both = [line(0, 'context', 'data-current')];

  expect(stretchesIn({ left: both, right: both })).toMatchObject([
    { from: 0, to: 0, isOld: false, isNew: false, isCurrent: true },
  ]);
});
