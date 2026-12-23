import { expect, test } from 'vitest';

import {
  addPattern,
  pathMatcher,
  listPatterns,
  patternJudge,
  patternFor,
  patternForEnding,
  patternsIn,
} from './pathPatterns.ts';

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

test.for([
  ['src/a.ts', undefined],
  ['src/a.snap', 'hidden'],
  ['docs/a.snap', 'hidden'],
  ['docs/keep.snap', 'hidden'],
  ['src/keep.snap', 'shown'],
] as const)('tells what patterns say about %s', ([path, verdict]) => {
  const judge = patternJudge(['*.snap', '!keep.snap', 'docs/']);

  expect(judge(path)).toBe(verdict);
});

test.for([
  ['?.ts', '😀.ts', true],
  ['??.ts', '😀.ts', false],
  ['?.ts', 'é.ts', true],
  ['[😀].ts', '😀.ts', true],
  ['[😀].ts', '😁.ts', false],
  ['[😀-😃]*.ts', 'a/😁b.ts', true],
  ['😀*', '😀.ts', true],
] as const)('takes a letter as one, so %s on %s gives %s', ([pattern, path, isHidden]) => {
  const matches = pathMatcher([pattern]);

  expect(matches(path)).toBe(isHidden);
});

test.for([
  ['stars in a name', '*a'.repeat(5000) + 'b', 'a'.repeat(5000)],
  ['stars for folders', '**/a/'.repeat(500) + 'b', 'a/'.repeat(1000) + 'c'],
  ['sets', '*[a-b]'.repeat(2000) + 'c', 'ab'.repeat(2000)],
] as const)('is quick with many %s', ([, pattern, path]) => {
  const matches = pathMatcher([pattern]);
  const start = performance.now();

  expect(matches(path)).toBe(false);
  expect(performance.now() - start).toBeLessThan(2000);
});

test.for([
  [['a', 'b'], 'a, b'],
  [['a, b'], String.raw`a\, b`],
  [[String.raw`a\,b`, '*.ts'], String.raw`a\,b, *.ts`],
] as const)('writes %j as a list that reads back the same', ([patterns, list]) => {
  expect(listPatterns(patterns)).toBe(list);

  const paths = ['a', 'b', 'a, b', 'a,b', 'c.ts'];
  const written = pathMatcher(patternsIn(list));

  expect(paths.filter(written)).toEqual(paths.filter(pathMatcher(patterns)));
});
