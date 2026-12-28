import { expect, test } from 'vitest';

import { scrollKeys } from './scrollKeys.ts';

const plain = {
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  repeat: false,
  shiftKey: false,
  timeStamp: 0,
};

const ctrl = { ctrlKey: true };
const shift = { shiftKey: true };

/** What the last of some presses means. */
const lastOf = (...presses: readonly (Partial<typeof plain> & { readonly key: string })[]) => {
  const read = scrollKeys();

  return presses.map((press) => read({ ...plain, ...press })).at(-1);
};

test.for([
  ['Ctrl+D', [{ key: 'd', ...ctrl }], 'halfDown'],
  ['Ctrl+U with Caps Lock', [{ key: 'U', ...ctrl }], 'halfUp'],
  ['⌘D', [{ key: 'd', metaKey: true }], undefined],
  ['Ctrl+Shift+D', [{ key: 'D', ...ctrl, ...shift }], undefined],
  ['Shift+G', [{ key: 'G', ...shift }], 'end'],
  ['G', [{ key: 'g' }], 'waits'],
  ['G G', [{ key: 'g' }, { key: 'g', timeStamp: 900 }], 'start'],
  ['G and a late G', [{ key: 'g' }, { key: 'g', timeStamp: 1100 }], 'waits'],
  ['a held G', [{ key: 'g' }, { key: 'g', repeat: true, timeStamp: 500 }], 'waits'],
  ['G D', [{ key: 'g' }, { key: 'd' }], undefined],
  ['G V', [{ key: 'g' }, { key: 'v' }], 'mistaken'],
  ['G V V', [{ key: 'g' }, { key: 'v' }, { key: 'v' }], undefined],
  ['G Shift+Q', [{ key: 'g' }, { key: 'Shift', ...shift }, { key: 'Q', ...shift }], 'mistaken'],
  ['G Down G', [{ key: 'g' }, { key: 'ArrowDown' }, { key: 'g' }], 'waits'],
  ['G Ctrl+D G', [{ key: 'g' }, { key: 'd', ...ctrl }, { key: 'g' }], 'waits'],
  ['a held Ctrl+D', [{ key: 'd', ...ctrl, repeat: true }], 'halfDown'],
  ['V', [{ key: 'v' }], undefined],
] as const)('%s', ([, presses, meaning]) => {
  expect(lastOf(...presses)).toBe(meaning);
});
