import { expect, test } from 'vitest';

import { portFor } from './ports.ts';

test('worktree ports are stable and overridable', () => {
  expect(portFor('/one')).toBe(portFor('/one'));
  expect(portFor('/two')).not.toBe(portFor('/one'));
  expect(portFor('/one', 42)).toBe(18042);
  expect(portFor('/two', 42)).toBe(18042);
});

test('advances past occupied ports within a browser-safe range', () => {
  expect(portFor('/one', 2999, 1)).toBe(18000);
});

test('negative offsets never leave the range', () => {
  expect(portFor('/one', -1)).toBe(20999);
});
