import { expect, test } from 'vitest';

import { dataFolderIn } from './dataFolder.ts';

const homeless = () => {
  throw new Error('No home folder');
};

test.for([
  ['linux', '', '/home/ada/.local/share/lagotto'],
  ['darwin', '', '/home/ada/Library/Application Support/lagotto'],
  ['linux', '/data', '/data/lagotto'],
  ['darwin', '/data', '/data/lagotto'],
  ['linux', 'data', '/home/ada/.local/share/lagotto'],
] as const)('on %s with XDG_DATA_HOME "%s" saves in %s', ([platform, chosen, folder]) => {
  expect(dataFolderIn(platform, () => '/home/ada', chosen)).toBe(folder);
});

test('needs no home folder when another one is chosen', () => {
  expect(dataFolderIn('linux', homeless, '/data')).toBe('/data/lagotto');
});
