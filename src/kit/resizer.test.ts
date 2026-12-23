import { expect, test } from 'vitest';

import { isDraggedShut, limitWidth, widthAfterKey } from './resizer.ts';

test('the panel leaves room for its own text and for the diff', () => {
  expect(limitWidth(20, 1000)).toBe(180);
  expect(limitWidth(900, 1000)).toBe(600);
  expect(limitWidth(300.4, 1000)).toBe(300);
  expect(limitWidth(300, 200)).toBe(180);
});

test('the panel closes once its edge is past half the smallest width', () => {
  expect(isDraggedShut(90)).toBe(false);
  expect(isDraggedShut(89)).toBe(true);
  expect(isDraggedShut(-20)).toBe(true);
});

test('arrow keys move the edge and other keys do not', () => {
  expect(widthAfterKey('ArrowLeft', 300)).toBe(284);
  expect(widthAfterKey('ArrowRight', 300)).toBe(316);
  expect(widthAfterKey('Tab', 300)).toBeUndefined();
});
