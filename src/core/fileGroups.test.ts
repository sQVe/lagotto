import { expect, test } from 'vitest';

import { byReadingOrder, classify, folderOrder } from './fileGroups.ts';

test.for([
  ['src/queue.ts', 'code'],
  ['docs/example.ts', 'code'],
  ['schema.sql', 'code'],
  ['LICENSE-checker.go', 'code'],
  ['src/latest.ts', 'code'],
  ['src/contest/score.ts', 'code'],
  ['src/queue.test.ts', 'tests'],
  ['src/__tests__/queue.ts', 'tests'],
  ['tests/fixtures/data.json', 'tests'],
  ['server/queue_test.go', 'tests'],
  ['test_queue.py', 'tests'],
  ['app/QueueTest.java', 'tests'],
  ['test.ts', 'tests'],
  ['lib/queue_test.dart', 'tests'],
  ['.pnpmfile.test.cjs', 'tests'],
  ['spec/support/login.rb', 'tests'],
  ['spec/openapi.sql', 'code'],
  ['README.md', 'docs'],
  ['CHANGELOG', 'docs'],
  ['docs/index.html', 'docs'],
  ['src/index.html', 'code'],
  ['LICENSE', 'docs'],
  ['notes.txt', 'docs'],
  ['docs/test.md', 'docs'],
  ['package.json', 'config'],
  ['requirements.txt', 'config'],
  ['requirements-test.txt', 'config'],
  ['vite.config.ts', 'config'],
  ['.github/workflows/ci.yml', 'config'],
  ['.github/workflows/test.yml', 'config'],
  ['openapi.spec.yaml', 'config'],
  ['.gitignore', 'config'],
  ['Dockerfile', 'config'],
  ['src/ui/logo.svg', 'assets'],
  ['public/Photo.JPG', 'assets'],
  ['public/intro.mp4', 'assets'],
  ['public/chime.mp3', 'assets'],
  ['public/inter.woff2', 'assets'],
  ['public/photo.jfif', 'assets'],
  ['public/demo.ogv', 'assets'],
  ['public/Family.ttc', 'assets'],
  ['docs/flow.png', 'assets'],
  ['tests/fixtures/wide.png', 'assets'],
  ['.github/banner.png', 'assets'],
  ['src/png.ts', 'code'],
  ['src/logo.svg.ts', 'code'],
] as const)('%s belongs with %s', ([path, group]) => {
  expect(classify(path)).toEqual({ group });
});

test.for([
  ['pnpm-lock.yaml', 'lock file'],
  ['web/Cargo.lock', 'lock file'],
  ['public/app.min.js', 'minified file'],
  ['public/app.js.map', 'source map'],
  ['src/api.generated.ts', 'named as generated code'],
  ['src/__generated__/schema.ts', 'named as generated code'],
  ['src/__generated__/icon.svg', 'named as generated code'],
  ['proto/queue.pb.go', 'named as generated code'],
  ['api/zz_generated.deepcopy.go', 'named as generated code'],
  ['api/client_generated.go', 'named as generated code'],
] as const)('%s is generated (%s)', ([path, reason]) => {
  expect(classify(path)).toEqual({ group: 'generated', reason });
});

test('the repository decides which files are generated', () => {
  expect(classify('src/client.ts', true)).toEqual({
    group: 'generated',
    reason: 'marked as generated in .gitattributes',
  });

  expect(classify('pnpm-lock.yaml', false)).toEqual({ group: 'config' });
});

test('files read code first, then folders before files, with numbers in order', () => {
  const paths = [
    'pnpm-lock.yaml',
    'logo.png',
    'README.md',
    'src/item10.ts',
    'src/item2.ts',
    'src/ui/view.ts',
    'main.ts',
    'src/item2.test.ts',
    'package.json',
  ];

  const files = paths.map((path) => ({ path, group: classify(path).group }));
  const ordered = files.toSorted(byReadingOrder);

  expect(ordered.map(({ path }) => path)).toEqual([
    'src/ui/view.ts',
    'src/item2.ts',
    'src/item10.ts',
    'main.ts',
    'src/item2.test.ts',
    'README.md',
    'package.json',
    'logo.png',
    'pnpm-lock.yaml',
  ]);
});

test('a folder that replaced a file of the same name stays with the other folders', () => {
  const files = ['src/thing/inner.ts', 'src/ui/a.ts', 'src/ui/b.ts', 'src/thing'].map((path) => ({
    path,
    group: 'code' as const,
  }));

  const pairs = files.flatMap((left, i) =>
    files.map((right, j) => ({ order: Math.sign(byReadingOrder(left, right)), expected: i - j })),
  );

  for (const { order, expected } of pairs) {
    expect(order).toBe(Math.sign(expected));
  }
});

test('folder order mixes the groups and keeps folders before files', () => {
  const files = ['src/view.ts', 'main.ts', 'docs/guide.md', 'src/view.test.ts'].map((path) => ({
    path,
  }));

  expect(folderOrder(files)).toEqual([2, 3, 0, 1]);
});
