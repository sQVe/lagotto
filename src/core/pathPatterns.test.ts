import { expect, test } from 'vitest';

import { addPattern, patternFor, patternForEnding, patternsIn } from './pathPatterns.ts';

test.for([
  ['', []],
  [' , ,', []],
  ['*.snap, docs/', ['*.snap', 'docs/']],
  ['*.snap,', ['*.snap']],
  [String.raw`a\,b , c`, [String.raw`a\,b`, 'c']],
  [String.raw`end\ `, [String.raw`end\ `]],
  [String.raw`end\\  `, [String.raw`end\\`]],
  ['end\\', []],
] as const)('reads the patterns in "%s"', ([list, patterns]) => {
  expect(patternsIn(list)).toEqual(patterns);
});

test.for([
  ['docs/', '/docs/'],
  ['src/docs/', 'src/docs/'],
  ['deploy.yaml', '/deploy.yaml'],
  ['app/[id]/page.tsx', String.raw`app/\[id]/page.tsx`],
  ['a,b', String.raw`/a\,b`],
  ['#docs/a.ts', String.raw`\#docs/a.ts`],
] as const)('makes a pattern for %s', ([path, pattern]) => {
  expect(patternFor(path)).toBe(pattern);
});

test.for([
  ['src/view.ts', '*.ts'],
  ['src/view.test.ts.snap', '*.test.ts.snap'],
  ['.config.json', '*.json'],
  ['.gitignore', undefined],
  ['some.folder/Makefile', undefined],
] as const)('makes a pattern for the ending of %s', ([path, pattern]) => {
  expect(patternForEnding(path)).toBe(pattern);
});

test.for([
  ['', '*.snap', '*.snap'],
  ['docs/ ,', '*.snap', 'docs/, *.snap'],
  ['*.snap, docs/', 'docs/', '*.snap, docs/'],
  ['*.ts, !keep.ts', '*.ts', '!keep.ts, *.ts'],
  ['end\\', '*.ts', '*.ts'],
] as const)('adds to "%s" the pattern %s', ([list, pattern, added]) => {
  expect(addPattern(list, pattern)).toBe(added);
});
