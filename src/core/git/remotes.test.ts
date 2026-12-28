import { expect, it } from 'vitest';

import { nameRemote } from './remotes.ts';

it.each([
  'git@github.com:sQVe/lagotto.git',
  'https://github.com/sQVe/lagotto.git',
  'https://someone:secret@github.com/sQVe/lagotto',
  'ssh://git@github.com/sQVe/lagotto.git/',
  'ssh://git@github.com:22/sQVe/lagotto.git',
])('gives %s the name that it has everywhere', (address) => {
  expect(nameRemote(address)).toBe('github.com/sqve/lagotto');
});

it.each([
  ['git@example.com:123/project.git', 'example.com/123/project'],
  ['git@example.com:/srv/project.git', 'example.com/srv/project'],
])('takes %s apart as Git does', (address, name) => {
  expect(nameRemote(address)).toBe(name);
});
