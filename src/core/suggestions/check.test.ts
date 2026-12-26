import { expect, test } from 'vitest';

import { isQuoted, lineWith, namesOthers, reasonText } from './check.ts';

const lines = ['export const openHidden = (id: number) => {', '  const a = 1;', '  }', '  }'];

test.for([
  ['export const openHidden = (id: number) => {', true],
  ['const a = 1;', true],
  ['openHidden = (id', true],
  ['const a = 2;', false],
  // It is in a line, but says nothing about it.
  ['const', false],
  ['}', false],
  ['', false],
] as const)('takes %j for a quote: %s', ([text, expected]) => {
  expect(isQuoted(lines, text)).toBe(expected);
});

test('finds the quoted line nearest to the named one', () => {
  const calls = ['read(file);', 'other();', 'read(file);', 'read(file);'];

  expect(lineWith(calls, { text: 'read(file);', line: 3 })).toBe(3);
  expect(lineWith(calls, { text: '  read(file);', line: 90 })).toBe(4);
  expect(lineWith(calls, { text: 'write(file);', line: 1 })).toBeUndefined();
});

const files = {
  quoted: ['src/git.ts', 'src/old.ts', 'src/app/host.ts', 'web/[id]/page.tsx', 'webapp/page.tsx'],
  all: [
    'app/page.tsx',
    '.gitignore',
    'web/+page.svelte',
    'web/[slug].tsx',
    '(web)/[slug]/page.tsx',
    'src/git.ts',
    'src/app/host.ts',
    'src/ui/host.ts',
    'src/ui/git.ts',
    'run.py',
    'a.json',
  ],
};

test.for([
  ['Adds readDiff, which git.ts calls', false],
  ['Adds review.files, needs Node.js and reads b.json', false],
  ['src/app/host.ts:12 and app/host.ts call it.', false],
  ['Renamed from old.ts', false],
  ['ui/git.ts calls it', true],
  ['Called by host.ts and (run.py)', true],
  ['Reads `a.json`.', true],
  ['Called by ./run.py', true],
  ['Called by ../ui/host.ts', true],
  ['Called by @/ui/host.ts', true],
  ['Called by ./app/host.ts', false],
  ['Listed in .gitignore', true],
  ['Called by [run.py](tools/run.py)', true],
  ['Called by $lib/run.py', true],
  ['Called by load(run.py)', true],
  ['Joins git.ts+run.py', true],
  ['Called by ([slug].tsx)', true],
  ['Called by rerun.py, run.pyc and run.py.bak', false],
  ['Called by my-run.py', false],
  ['Called by app/page.tsx', true],
  ['Called by webapp/page.tsx', false],
  ['Drawn by +page.svelte', true],
  ['Drawn by [slug].tsx', true],
  ['Drawn by (web)/[slug]/page.tsx', true],
  ['Drawn by [id]/page.tsx (web/[id]/page.tsx)', false],
] as const)('tells whether %j names a file without a quote: %s', ([reason, expected]) => {
  expect(namesOthers(reason, files)).toBe(expected);
});

test.for([
  [' Called from\nhost.ts:12-14 \u202E', 'Called from host.ts \uFFFD'],
  ['Listens on 127.0.0.1:8080', 'Listens on 127.0.0.1:8080'],
] as const)('shows the reason %j on one line, without line numbers of files', ([reason, shown]) => {
  expect(reasonText(reason)).toBe(shown);
});
