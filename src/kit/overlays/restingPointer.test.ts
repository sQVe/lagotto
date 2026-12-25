import { expect, test } from 'vitest';

import { pointerRest } from './restingPointer.ts';

const here = { screenX: 300, screenY: 200 };
const there = { screenX: 300, screenY: 201 };

test('a row that appears under a still pointer does not count as pointed at', () => {
  const rest = pointerRest();

  expect(rest.holds(here)).toBe(true);
  expect(rest.wakes(here)).toBe(false);
  expect(rest.holds(here)).toBe(true);
});

test('the first real move counts, and only once', () => {
  const rest = pointerRest();

  rest.holds(here);

  expect(rest.wakes(there)).toBe(true);
  expect(rest.wakes(here)).toBe(false);
  expect(rest.holds(here)).toBe(false);
});

test('a key puts the pointer to rest until it moves', () => {
  const rest = pointerRest();

  rest.holds(here);
  rest.wakes(there);
  rest.press();

  expect(rest.holds(there)).toBe(true);
  expect(rest.wakes(there)).toBe(false);
  expect(rest.wakes(here)).toBe(true);
});

test('rows that the wheel turns under the pointer count as pointed at', () => {
  const rest = pointerRest();

  rest.turnWheel();

  expect(rest.holds(here)).toBe(false);
});
