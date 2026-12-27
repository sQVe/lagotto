import { expect, test } from 'vitest';

import { typeInMenu } from './menuTyping.ts';

const row = (short: string, label: string, ...keys: string[]) => ({
  names: [short, label],
  keys,
  disabled: false,
});

const file = [
  row('Beside diff', 'Open file beside diff', 'O'),
  row('In editor', 'Open in editor', 'E'),
  row('Path', 'Copy path'),
  row('File name', 'Copy file name'),
  row('Mark as viewed', '', 'V'),
  row('Comment on file', '', 'Shift', 'C'),
  row('Add to Review', '', 'R'),
  row('Expand file', ''),
];

const selection = [
  row('Copy', '', 'Ctrl', 'C'),
  row('Open in editor', '', 'E'),
  row('Show definition and uses', '', 'D'),
  row('Comment', '', 'C'),
  row('Mark selected lines as viewed', '', 'Space'),
];

/** Types letters shortly after each other, a capital with Shift, and names the row marked last. */
const type = (rows: typeof file, letters: string, { marked = -1, pause = 100 } = {}) => {
  let typed: ReturnType<typeof typeInMenu>['typed'] | undefined;
  let now = marked;

  letters.split('').forEach((key, index) => {
    const isShifted = key !== key.toLowerCase();

    const next = typeInMenu(rows, typed, now, {
      key,
      shiftKey: isShifted,
      timeStamp: index * pause,
    });

    typed = next.typed;

    now = next.row === -1 ? now : next.row;
  });

  return rows[now]?.names[0];
};

test.each([
  ['o', 'Beside diff'],
  ['e', 'In editor'],
  ['v', 'Mark as viewed'],
  ['r', 'Add to Review'],
  ['C', 'Comment on file'],
])('%s marks the row of a file that shows it as its key', (letter, name) => {
  expect(type(file, letter)).toBe(name);
  expect(type(file, letter, { marked: 2 })).toBe(name);
});

test.each([
  ['c', 'Comment'],
  ['d', 'Show definition and uses'],
  ['e', 'Open in editor'],
])('%s marks the row of a selection that shows it as its key', (letter, name) => {
  expect(type(selection, letter)).toBe(name);
});

test.each([
  ['c', 'Path'],
  ['p', 'Path'],
  ['copy f', 'File name'],
  ['path', 'Path'],
  ['ex', 'Expand file'],
  ['z', undefined],
])('%s marks a row by its short or full name', (letters, name) => {
  expect(type(file, letters)).toBe(name);
});

test('the same letter again marks the next row with that name, and goes around', () => {
  expect(type(file, 'cc')).toBe('File name');
  expect(type(file, 'cc', { pause: 2000 })).toBe('File name');
  expect(type(file, 'cccc')).toBe('Path');
  expect(type(file, 'oo')).toBe('Beside diff');
});

test('a word that fits no row stays, also when one of its letters is a key', () => {
  expect(type(file, 'pave')).toBe('Path');
  expect(type(file, 'viewed')).toBe('Mark as viewed');
  expect(type(file, 'review')).toBe('Add to Review');
});

test('a second key right after a wrong one marks its own row', () => {
  expect(type(file, 'cv')).toBe('Mark as viewed');
  expect(type(file, 'oe')).toBe('In editor');
  expect(type(file, 'cve')).toBe('Mark as viewed');
});

test.each(['name', 'delete', 'diff'])('%s starts no name, so it marks nothing', (letters) => {
  expect(type(file, letters)).toBeUndefined();
});

test.each(['e', 'open in editor', 'pe'])('%s marks a dimmed row, never another one', (letters) => {
  const deleted = file.map(({ names, keys }) => ({ names, keys, disabled: keys.includes('E') }));

  expect(type(deleted, letters)).toBe('In editor');
});

test('letters mark a dimmed row only when no other one has that name', () => {
  const copied = file.map(({ names, keys }, index) => ({ names, keys, disabled: index === 2 }));

  expect(type(copied, 'copy')).toBe('File name');
});
