import { expect, test } from 'vitest';

import { limitWidth, parseWidth, widthAfterKey } from './resizer.ts';

test.for([
  ['320', 320],
  [null, undefined],
  ['', undefined],
  ['12', undefined],
  ['320px', undefined],
  ['-320', undefined],
] as const)('a saved width of %s is read as %s', ([saved, width]) => {
  expect(parseWidth(saved)).toBe(width);
});

test('the panel leaves room for its own text and for the diff', () => {
  expect(limitWidth(20, 1000)).toBe(180);
  expect(limitWidth(900, 1000)).toBe(600);
  expect(limitWidth(300.4, 1000)).toBe(300);
  expect(limitWidth(300, 200)).toBe(180);
});

test('arrow keys move the edge and other keys do not', () => {
  expect(widthAfterKey('ArrowLeft', 300)).toBe(284);
  expect(widthAfterKey('ArrowRight', 300)).toBe(316);
  expect(widthAfterKey('Tab', 300)).toBeUndefined();
});
