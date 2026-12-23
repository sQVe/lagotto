import { expect, test } from 'vitest';

import { commands, hotkey, keysOf } from './commands.ts';
import { moveKeys } from './DiffView/fileHeader/shortcut.ts';

test('Shift is written before its key', () => {
  const command = { name: 'Example', key: ' ', modified: false, shifted: true };

  expect(keysOf(command, false)).toEqual(['Shift', 'Space']);
});

test('the buttons of a file header show the keys that work', () => {
  expect(moveKeys).toEqual({ review: keysOf(commands.review), putOff: keysOf(commands.putOff) });
});

test.for([
  [commands.files, false, ['Ctrl', 'P'], { ctrl: true, meta: false }],
  [commands.search, true, ['⌘', 'F'], { ctrl: false, meta: true }],
  [commands.menu, false, ['Ctrl', 'K'], { ctrl: true, meta: false }],
  [commands.nextChange, false, ['J'], { ctrl: false, meta: false }],
  [commands.nextFile, true, ['N'], { ctrl: false, meta: false }],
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
