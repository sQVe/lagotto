import { expect, test } from 'vitest';

import { nameRepository } from './repositories.ts';

test.for([
  ['/home/ada/code/shop/.git', 'shop', '~/code/shop'],
  ['/home/ada/code/shop/.bare', 'shop', '~/code/shop'],
  ['/srv/shop.git', 'shop', '/srv/shop.git'],
  ['/home/adam/shop/.git', 'shop', '/home/adam/shop'],
  ['/home/ada/.dotfiles', '.dotfiles', '~/.dotfiles'],
  ['/srv/.dotfiles.git', '.dotfiles', '/srv/.dotfiles.git'],
  ['/.git', '/', '/'],
] as const)('names %s %s, at %s', ([folder, name, path]) => {
  expect(nameRepository(folder, '/home/ada')).toEqual({ name, path });
});

test('writes the whole path when no home folder is known', () => {
  expect(nameRepository('/home/ada/shop/.git', undefined).path).toBe('/home/ada/shop');
});
