import { expect, test } from 'vitest';

import { addNames, relatedTo } from './relatedFiles.ts';
import type { NamedFiles } from './relatedFiles.ts';

const relatedIn = (path: string, paths: readonly string[]) => {
  const files: NamedFiles = new Map();

  addNames(files, paths);

  return relatedTo(path, files);
};

const project = [
  'src/ui/menu.ts',
  'src/ui/menu.css',
  'src/ui/menu.test.ts',
  'src/ui/menuTyping.ts',
  'src/ui/menuTyping.test.ts',
  'src/ui/card.tsx',
  'src/ui/card.module.css',
  'src/ui/card.test.ts',
  'src/ui/plain.ts',
  'src/a/index.ts',
  'src/b/index.ts',
  'src/b/index.test.ts',
  'src/host.ts',
  'tests/index.test.ts',
  'tests/host.test.ts',
  'app/billing/tax.py',
  'app/shipping/tax.py',
  'tests/billing/test_tax.py',
  'core/run.go',
  'core/run_test.go',
  'src/main/java/shop/Cart.java',
  'src/test/java/shop/CartTest.java',
  'docs/menu.md',
  'lib/list.ts',
  'lib/__tests__/list.ts',
  'lib/shown/row.ts',
  'lib/__tests__/shown/row.ts',
  'lib/__tests__/shown/row.json',
];

test.for([
  ['src/ui/menu.ts', ['src/ui/menu.test.ts', 'src/ui/menu.css']],
  ['src/ui/menu.css', ['src/ui/menu.ts']],
  ['src/ui/menu.test.ts', ['src/ui/menu.ts']],
  ['src/ui/card.tsx', ['src/ui/card.test.ts', 'src/ui/card.module.css']],
  ['src/ui/card.test.ts', ['src/ui/card.tsx']],
  ['src/host.ts', ['tests/host.test.ts']],
  ['tests/host.test.ts', ['src/host.ts']],
  ['app/billing/tax.py', ['tests/billing/test_tax.py']],
  ['tests/billing/test_tax.py', ['app/billing/tax.py']],
  ['lib/list.ts', ['lib/__tests__/list.ts']],
  ['lib/__tests__/list.ts', ['lib/list.ts']],
  ['lib/shown/row.ts', ['lib/__tests__/shown/row.ts']],
  ['lib/__tests__/shown/row.ts', ['lib/shown/row.ts']],
  ['core/run.go', ['core/run_test.go']],
  ['src/test/java/shop/CartTest.java', ['src/main/java/shop/Cart.java']],
] as const)('%s goes with %j', ([path, related]) => {
  expect(relatedIn(path, project)).toEqual(related);
});

test.for(['src/ui/plain.ts', 'docs/menu.md', 'Makefile', '.gitignore'])(
  'nothing goes with %s',
  (path) => {
    expect(relatedIn(path, project)).toEqual([]);
  },
);

test('does not guess which of two files far apart a test is for', () => {
  expect(relatedIn('tests/index.test.ts', project)).toEqual([]);
  expect(relatedIn('src/a/index.ts', project)).toEqual([]);
  expect(relatedIn('src/b/index.ts', project)).toEqual(['src/b/index.test.ts']);
  expect(relatedIn('app/shipping/tax.py', project)).toEqual([]);
});

test('puts the test beside the code before those in other folders', () => {
  const paths = [
    'tests/menu.test.ts',
    'src/menu.ts',
    'src/menu.test.ts',
    'app.test.ts',
    'src/app.ts',
  ];

  expect(relatedIn('src/menu.ts', paths)).toEqual(['src/menu.test.ts', 'tests/menu.test.ts']);
  // Only a folder for tests holds the tests of other folders.
  expect(relatedIn('src/app.ts', paths)).toEqual([]);
});

test('names a path once that Git lists twice', () => {
  const paths = ['menu.ts', 'menu.ts', 'menu.test.ts', 'menu.test.ts'];

  expect(relatedIn('menu.ts', paths)).toEqual(['menu.test.ts']);
  expect(relatedIn('menu.test.ts', paths)).toEqual(['menu.ts']);
});
