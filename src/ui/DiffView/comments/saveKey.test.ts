import { expect, test } from 'vitest';

import { isSaveKey } from './saveKey.ts';

const press = (
  key: string,
  held: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean },
) => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  ...held,
});

test.for([
  ['Enter', {}, true, false],
  ['Enter', { shiftKey: true }, false, true],
  ['Enter', { ctrlKey: true }, true, true],
  ['Enter', { metaKey: true }, true, true],
  ['a', {}, false, false],
  ['A', { shiftKey: true }, false, false],
] as const)('%s with %o saves as the reader chose', ([key, held, withEnter, withShift]) => {
  const pressed = press(key, held);

  expect([isSaveKey(pressed, 'enter'), isSaveKey(pressed, 'shiftEnter')]).toEqual([
    withEnter,
    withShift,
  ]);
});
