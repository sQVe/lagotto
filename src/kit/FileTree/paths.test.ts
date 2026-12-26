import { expect, test } from 'vitest';

import { countFiles, folderPath, foldersIn, shortNames, treePaths } from './paths.ts';

const code = (path: string) => ({ path, group: 'Code' });

test('folders that hold only one folder share a row, but group headings stay separate', () => {
  const files = [
    code('src/queue/worker.ts'),
    code('src/queue/retry.ts'),
    { path: 'tests/worker.test.ts', group: 'Tests' },
  ];

  expect(treePaths(files)).toEqual([
    'Code/src\u2009\u2215\u2009queue/worker.ts',
    'Code/src\u2009\u2215\u2009queue/retry.ts',
    'Tests/tests/worker.test.ts',
  ]);
});

test('a folder that also holds a file keeps its own row', () => {
  expect(treePaths([code('src/ui/view.ts'), code('src/main.ts')])).toEqual([
    'Code/src/ui/view.ts',
    'Code/src/main.ts',
  ]);
});

test('every changed file keeps its own row when paths collide', () => {
  const files = [code('src/a/b.ts'), code('src/a'), code('one.ts'), code('one.ts'), code('sub/')];
  const paths = treePaths(files);

  expect(paths).toEqual([
    'Code/src/a/b.ts',
    'Code/src/a (2)',
    'Code/one.ts',
    'Code/one.ts (2)',
    'Code/sub',
  ]);
});

test('no file shares its path with a folder or another file, whatever the names are', () => {
  const names = ['a', 'a/b', 'a/b/c', 'a (2)', 'a (2)/b', 'a (3)/b', 'a (3)/b (2)/c'];
  const pairs = names.flatMap((one) => names.map((other) => [one, other]));
  const lists = pairs.flatMap((some) => pairs.map((others) => some.concat(others)));

  for (const listed of lists) {
    const paths = treePaths(listed.map(code));
    const folders = countFiles(paths);
    const own = new Set(paths.filter((path) => !folders.has(path + '/')));

    expect({ listed, own: own.size }).toEqual({ listed, own: listed.length });
  }
});

test('without groups, files and joined folders sit directly in the tree', () => {
  const files = ['src/queue/worker.ts', 'src/queue/retry.ts', 'docs/guide.md', 'README.md'];

  expect(treePaths(files.map((path) => ({ path })))).toEqual([
    'src\u2009\u2215\u2009queue/worker.ts',
    'src\u2009\u2215\u2009queue/retry.ts',
    'docs/guide.md',
    'README.md',
  ]);
});

test('each folder counts every file below it', () => {
  const counts = countFiles(['src/ui/view.ts', 'src/ui/style/tokens.css', 'src/main.ts', 'one.ts']);

  expect(Object.fromEntries(counts)).toEqual({ 'src/': 3, 'src/ui/': 2, 'src/ui/style/': 1 });
});

test.each([
  [false, 'src/queue/'],
  [true, 'src/queue/'],
])('a folder that shares its row has a path, also below a heading: %s', (grouped, path) => {
  const file = { path: 'src/queue/worker.ts', ...(grouped ? { group: 'Code' } : {}) };
  const [place = ''] = treePaths([file]);
  const headings = grouped ? 1 : 0;

  expect(folderPath(place.slice(0, place.lastIndexOf('/') + 1), headings)).toBe(path);
});

test.for([
  ['a folder', 'Code/src/ui/', ['Code/src/ui/']],
  [
    'folders that share a row',
    'Code/src\u2009\u2215\u2009ui/kit\u2009\u2215\u2009style/',
    ['Code/src/ui/kit/', 'Code/src/ui/kit/style/'],
  ],
] as const)('the row of %s stands for each of them', ([, row, folders]) => {
  expect(foldersIn(row)).toEqual(folders);
});

test('files that share a name show as many folders as tell them apart', () => {
  const paths = ['src/ui/index.ts', 'src/queue/index.ts', 'lib/ui/index.ts', 'index.ts', 'one.ts'];
  const joiner = '\u2009\u2215\u2009';

  expect(shortNames(paths)).toEqual([
    ['src', 'ui', 'index.ts'].join(joiner),
    ['queue', 'index.ts'].join(joiner),
    ['lib', 'ui', 'index.ts'].join(joiner),
    'index.ts',
    'one.ts',
  ]);

  expect(shortNames(['a/one.ts', 'a/one.ts'])).toEqual(
    ['a', 'a'].map((name) => name + joiner + 'one.ts'),
  );
});

test('a folder below two headings has the path that it has in the repository', () => {
  expect(folderPath('Files/Code/src/', 2)).toBe('src/');
});
