import { expect, test } from 'vitest';

import { editorFault, fillCommand } from './editor.ts';

const place = { file: '/code/shop/src/queue.ts', line: 41 };

test.for([
  ['kitty nvim +{line} {file}', ['kitty', 'nvim', '+41', place.file]],
  ['  code  --goto {file}:{line} ', ['code', '--goto', place.file + ':41']],
  ['open {file}', ['open', place.file]],
  [`"/my apps/ed" '--title=it"s' "" {file}`, ['/my apps/ed', '--title=it"s', '', place.file]],
  [`/my" "apps/ed {file}`, ['/my apps/ed', place.file]],
] as const)('fills in %s', ([command, words]) => {
  const { program, args } = fillCommand(command, place);

  expect(editorFault(command)).toBeUndefined();
  expect([program, ...args]).toEqual(words);
});

test.for([
  'two words.ts',
  `it's "quoted".ts`,
  '$(touch pwned) `touch pwned`; touch pwned.ts',
  'line\nbreak.ts',
  '-c.ts',
  '{line} {file}.ts',
  '$1$&.ts',
])('keeps the file name %j in one argument', (name) => {
  const file = '/code/' + name;

  expect(fillCommand('ed +{line} {file}', { file, line: 7 }).args).toEqual(['+7', file]);
  expect(fillCommand('ed {file}:{line}', { file, line: 7 }).args).toEqual([file + ':7']);
});

test.for([
  ['ed "{file}', 'A quote is not closed.'],
  ['', 'Start with the program to run.'],
  ['{file}', 'Start with the program to run.'],
  ['"" {file}', 'Start with the program to run.'],
  ['~/bin/ed {file}', 'Write the full path of the program, without ~.'],
  ['bin/ed {file}', 'Write the full path of the program, without ~.'],
  ['nvim +{line}', 'Add {file} where the file goes.'],
  [
    'sh -c "nvim {file}"',
    'Put {file} and {line} outside quotes. For more than one step, run a script of your own.',
  ],
] as const)('says what is wrong with %s', ([command, fault]) => {
  expect(editorFault(command)).toBe(fault);
});
