import { expect, test } from 'vitest';

import { commands, hotkey, keysOf } from './commands.ts';

test('Shift is written before its key', () => {
  expect(keysOf(commands.viewedLines, false)).toEqual(['Shift', 'Space']);
});

test.for([
  [commands.search, false, ['Ctrl', 'P'], { ctrl: true, meta: false }],
  [commands.search, true, ['⌘', 'P'], { ctrl: false, meta: true }],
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
