import { expect, test } from 'vitest';

import { handoffDelay } from './headerMotion.ts';

test('leaves slow scrolling and reduced motion to native sticky headers', () => {
  expect(handoffDelay(14, 16, false)).toBe(0);
  expect(handoffDelay(300, 16, true)).toBe(0);
  expect(handoffDelay(4, 0, false)).toBe(0);
});

test('coalesces fast crossings in either direction and a first jump after idle', () => {
  const delay = handoffDelay(140, 16, false);
  expect(delay).toBeGreaterThan(0);
  expect(handoffDelay(-140, 16, false)).toBe(delay);
  expect(handoffDelay(900, 2000, false)).toBe(delay);
  expect(handoffDelay(50, 2000, false)).toBe(0);
});
