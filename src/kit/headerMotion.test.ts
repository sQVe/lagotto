import { expect, test } from 'vitest';

import { handoffDelay, handoff, pinHeader } from './headerMotion.ts';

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

test('refreshes the same header after reset and skips unchanged draws', () => {
  const state = {
    current: 2,
    displayed: 2,
    index: 2,
    delay: 0,
    held: undefined,
    sameBar: true,
    fading: false,
  };

  expect(handoff(state)).toBe('keep');
  expect(handoff({ ...state, sameBar: false })).toBe('sync');
});

test('holds through intermediate crossings and fades on deceleration', () => {
  const crossing = {
    current: 0,
    displayed: 0,
    index: 1,
    delay: 60,
    held: undefined,
    sameBar: false,
    fading: false,
  };

  expect(handoff(crossing)).toBe('hold');

  const held = { ...crossing, current: 1, held: 20 };
  expect(handoff(held)).toBe('keep');
  expect(handoff({ ...held, index: 2 })).toBe('hold');
  expect(handoff({ ...held, index: 2, fading: true })).toBe('sync');
  expect(handoff({ ...held, index: 2, delay: 0 })).toBe('fade');
  expect(handoff({ ...held, index: 0 })).toBe('sync');
  expect(handoff({ ...held, index: 2, held: 180 })).toBe('sync');
});

test('keeps the live header pinned until it leaves a fast push zone', () => {
  const delay = handoffDelay(220, 32, false);

  expect(pinHeader(delay, false, 18)).toBe(true);
  expect(pinHeader(0, true, 18)).toBe(true);
  expect(pinHeader(0, true, 40)).toBe(false);
  expect(pinHeader(0, false, 18)).toBe(false);
  expect(pinHeader(handoffDelay(100, 500, false), false, 18)).toBe(false);
  expect(pinHeader(handoffDelay(45, 33, false), false, 18)).toBe(false);
  expect(pinHeader(handoffDelay(220, 32, true), false, 18)).toBe(false);
});

test('keeps the click target under the fading title on a slow final step', () => {
  const delay = handoffDelay(-30, 20, false);

  expect(pinHeader(delay, false, 18, true)).toBe(true);
  expect(pinHeader(delay, false, 40, true)).toBe(false);
  expect(pinHeader(delay, false, 18, false)).toBe(false);
});
