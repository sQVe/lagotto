import { expect, test } from 'vitest';

import { parseLagottoFile } from './lagottoFile.ts';

const paths = ['src/view.ts', 'src/view.ts.snap'];
const many = (count: number, pattern: string) => Array.from({ length: count }, () => pattern);
const hiding = (hide: unknown) => JSON.stringify({ hide });

test.for([
  ['{}', []],
  ['{ "hide": [] }', []],
  ['{ "hide": ["*.snap", "docs/api/", "a,b"] }', ['*.snap', 'docs/api/', 'a,b']],
  ['{ "hide": [" *.snap ", " "] }', ['*.snap']],
  [hiding(many(100, 'a'.repeat(100))), many(100, 'a'.repeat(100))],
] as const)('reads %s', ([text, hide]) => {
  expect(parseLagottoFile(text, paths)).toEqual({ hide });
});

test.for([
  ['', 'is not a JSON object.'],
  ['{ "hide": ["*.snap"], }', 'is not a JSON object.'],
  ['["*.snap"]', 'is not a JSON object.'],
  [hiding('*.snap'), 'needs a list of texts in “hide”.'],
  [hiding(['*.snap', 4]), 'needs a list of texts in “hide”.'],
  [hiding(many(101, 'a')), 'has more than 100 patterns.'],
  [hiding(['a'.repeat(101)]), 'has a pattern of more than 100 letters.'],
] as const)('hides nothing with %s', ([text, fault]) => {
  expect(parseLagottoFile(text, paths)).toEqual({ hide: [], fault: fault + ' It hides nothing.' });
});

test('hides nothing when the patterns and the paths together would take too long', () => {
  const text = hiding(many(100, '*a'.repeat(50)));
  const long = many(500, 'a'.repeat(250));

  expect(parseLagottoFile(text, long.slice(0, 10)).fault).toBeUndefined();
  expect(parseLagottoFile(text, long)).toMatchObject({ hide: [] });

  const deep = many(20_000, 'a/'.repeat(47) + 'a');

  expect(parseLagottoFile(hiding(['*']), deep).fault).toBeUndefined();
  expect(parseLagottoFile(hiding(many(100, '*')), deep)).toMatchObject({ hide: [] });
});

test('names what it does not know, and uses the rest', () => {
  expect(parseLagottoFile('{ "hide": ["*.snap"], "hidden": [], "theme": "x" }', paths)).toEqual({
    hide: ['*.snap'],
    fault: 'has names that Lagotto does not know: “hidden”, “theme”. The rest still counts.',
  });
});

test('names only a few strange names, shortened and without hidden letters', () => {
  const names = ['a\u202Eb', 'c'.repeat(50), '__proto__', 'four'];
  const text = '{' + names.map((name) => JSON.stringify(name) + ': 1').join(',') + '}';

  expect(parseLagottoFile(text, paths).fault).toBe(
    `has names that Lagotto does not know: “a\uFFFDb”, “${'c'.repeat(40)}…”, “__proto__” and more. ` +
      'The rest still counts.',
  );
});
