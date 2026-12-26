import { expect, test } from 'vitest';

import { nameTime } from './nameTime.ts';

test('names the day only when it is not today', () => {
  const at = new Date(2026, 11, 23, 9, 5).getTime();

  expect(nameTime(at, new Date(2026, 11, 23, 23, 59).getTime())).toBe('09:05');
  expect(nameTime(at, new Date(2026, 11, 24, 0, 1).getTime())).toBe('23 Dec 09:05');
});
