import { expect, test } from 'vitest';

import { commands, hotkey } from './commands.ts';
import { keyJobs, picturedKeys } from './keyboardPicture.ts';

const on = (key: string, onMac: boolean) =>
  keyJobs(true, onMac)
    .filter((job) => job.key === key)
    .map(({ how, does }) => [how, does]);

const names = (letters: boolean) => keyJobs(letters, false).map(({ does }) => does);

test('every command with a hotkey has its key in the picture', () => {
  const jobs = keyJobs(true, false);

  expect(jobs.filter(({ key }) => !picturedKeys.has(key))).toEqual([]);

  const missing = Object.values(commands).filter(({ short }) => !names(true).includes(short));

  expect(missing).toEqual([]);
});

test('a key says what it does alone, twice, with Shift and with Ctrl', () => {
  expect(on('C', false)).toEqual([
    ['', 'Comment'],
    ['Ctrl', 'Copy'],
    ['Shift', 'Comment on file'],
  ]);

  expect(on('B', false)).toContainEqual(['Ctrl+Shift', 'Sidebar']);

  expect(on('G', false)).toEqual([
    ['Twice', 'Start'],
    ['Shift', 'End'],
  ]);

  expect(on('D', true)).toEqual([
    ['', 'Definition and uses'],
    ['Ctrl', 'Half a page down'],
  ]);

  expect(on('F', true)).toEqual([['⌘', 'Search text']]);
  expect(on('/', false)).toEqual([['', 'Filter files']]);
  expect(on('U', false)).toContainEqual(['', 'Undo']);
});

test('letters and signs are not in the picture while they are turned off', () => {
  expect(names(false)).toContain('Half a page down');
  expect(names(false)).toContain('Mark change as viewed');
  expect(names(false)).toContain('Go back in diff');
  expect(names(false)).not.toContain('Next change');
  expect(names(false)).not.toContain('Select lines');
  expect(names(false)).not.toContain('Next file');
  expect(names(false)).not.toContain('These keys');
});

test('? works with Shift and without, and is a character in a text field', () => {
  const [shortcut, ...others] = hotkey(commands.keyboard, 0);

  expect(others).toEqual([]);
  expect(shortcut).toMatchObject({ key: '?', ctrl: false, meta: false, whileTyping: false });
  expect(shortcut?.shift).toBeUndefined();
});
