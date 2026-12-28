import { expect, test } from 'vitest';

import { commands, hotkey, keysOf, reloadKey, searchSlash, twoLetters } from './commands.ts';

test('Shift is written before its key', () => {
  const command = { name: 'Example', key: ' ', modified: false, shifted: true };

  expect(keysOf(command, false)).toEqual(['Shift', 'Space']);
});

test.for([
  [commands.files, false, ['Ctrl', 'P'], { ctrl: true, meta: false }],
  [commands.search, true, ['⌘', 'F'], { ctrl: false, meta: true }],
  [commands.menu, false, ['Ctrl', 'K'], { ctrl: true, meta: false }],
  [commands.nextChange, false, ['J'], { ctrl: false, meta: false, shift: false }],
  [commands.nextFile, true, ['Shift', 'J'], { ctrl: false, meta: false, shift: true }],
] as const)('a hotkey is pressed as it is written', ([command, onMac, keys, modifiers]) => {
  expect(keysOf(command, onMac)).toEqual(keys);

  expect(hotkey(command, 'pressed', { onMac })).toEqual([
    {
      key: command.key,
      message: 'pressed',
      whileTyping: command.modified,
      whileModal: false,
      ...modifiers,
    },
    {
      key: command.key.toUpperCase(),
      message: 'pressed',
      whileTyping: command.modified,
      whileModal: false,
      ...modifiers,
    },
  ]);
});

test('a key without a capital runs its command once', () => {
  expect(hotkey(commands.settings, 'pressed')).toHaveLength(1);
});

test('Shift distinguishes file comments from line comments and copy', () => {
  expect(hotkey(commands.comment, 0)[0]?.shift).toBe(false);
  expect(hotkey(commands.fileComment, 0)[0]?.shift).toBe(true);
  expect(hotkey(commands.copy, 0)[0]?.shift).toBe(false);
});

test('the reload key of a browser loads changes too, also while typing', () => {
  expect(keysOf(commands.load, false)).toEqual(['R']);

  expect(hotkey(reloadKey, 0, { onMac: false })[0]).toMatchObject({
    key: 'r',
    ctrl: true,
    whileTyping: true,
  });
});

test('/ works on a keyboard that needs Shift for it, and is a character in a text field', () => {
  const [slash, ...others] = hotkey(searchSlash, 0);

  expect(others).toEqual([]);
  expect(slash).toMatchObject({ key: '/', ctrl: false, meta: false, whileTyping: false });
  expect(slash?.shift).toBeUndefined();
});

test('Ctrl+D and Ctrl+U stay Ctrl on macOS', () => {
  expect(keysOf(commands.halfDown, true)).toEqual(['Ctrl', 'D']);

  expect(hotkey(commands.halfDown, 0, { onMac: true })[0]).toMatchObject({
    ctrl: true,
    meta: false,
    whileTyping: false,
  });
});

test('G is written twice when it has to be pressed twice', () => {
  expect(keysOf(commands.start)).toEqual(['G', 'G']);
});

test('after G, only another G or D means something', () => {
  const rows = twoLetters('g', { g: 'start', d: 'definition' }, 'nothing');
  const find = (key: string) => rows.find(({ keys }) => keys[0] === 'g' && keys[1] === key);

  expect(find('g')?.message).toBe('start');
  expect(find('D')?.message).toBe('definition');

  for (const key of ['v', 'q', 'j', 'u']) {
    expect(find(key)?.message).toBe('nothing');
  }
});
