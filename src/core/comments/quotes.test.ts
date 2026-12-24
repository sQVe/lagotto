import { expect, it } from 'vitest';

import { findQuote, quoteLines } from './quotes.ts';

const code = (text: string) => text.split('\n');

const file = code(`import { one } from './one.ts';

const first = () => {
  prepare();
  return one();
};

const second = () => {
  finish();
  return one();
};`);

const quoteOf = (lines: readonly string[], from: number, to = from) => {
  const [quote] = quoteLines({ old: [], new: lines }, { old: [], new: [[from, to]] }, 'new');

  if (!quote) {
    throw new Error('Nothing quoted');
  }

  return quote;
};

const cases: readonly {
  readonly name: string;
  readonly at: readonly [number, number];
  readonly now: readonly string[];
  readonly found: { readonly range: readonly [number, number]; readonly isSame: boolean };
}[] = [
  {
    name: 'stays where nothing changed',
    at: [4, 5],
    now: file,
    found: { range: [4, 5], isSame: true },
  },
  {
    name: 'follows lines that others pushed down',
    at: [8, 9],
    now: ['// New', '', ...file],
    found: { range: [10, 11], isSame: true },
  },
  {
    name: 'tells lines apart that read the same by the code around them',
    at: [10, 10],
    now: [...file.slice(0, 3), ...file.slice(5)],
    found: { range: [8, 8], isSame: true },
  },
  {
    name: 'follows a line that occurs once when all code around it is new',
    at: [9, 9],
    now: ['start();', '  finish();', 'stop();'],
    found: { range: [2, 2], isSame: true },
  },
  {
    name: 'does not move to a line that reads the same elsewhere',
    at: [10, 10],
    now: file.slice(0, 7),
    found: { range: [7, 7], isSame: false },
  },
  {
    name: 'is unsure about a repeated line when most code around it is new',
    at: [10, 10],
    now: file.with(7, 'const third = () => {'),
    found: { range: [10, 10], isSame: false },
  },
  {
    name: 'covers what took the place of the lines',
    at: [9, 9],
    now: [...file.slice(0, 8), '  stop();', '  finish(true);', ...file.slice(9)],
    found: { range: [9, 10], isSame: false },
  },
  {
    name: 'stays at the line above when its lines are gone',
    at: [9, 9],
    now: [...file.slice(0, 8), ...file.slice(9)],
    found: { range: [8, 8], isSame: false },
  },
  {
    name: 'stays at the first line when the file is empty',
    at: [9, 9],
    now: [],
    found: { range: [1, 1], isSame: false },
  },
];

it.each(cases)('$name', ({ at, now, found }) => {
  expect(findQuote(quoteOf(file, ...at), now)).toEqual(found);
});

it('is sure about lines without words only while the file is the same', () => {
  const braces = ['{', '{', '}', '}', '', '{', '{', '}', '}'];
  const quote = quoteOf(braces, 7);

  expect(findQuote(quote, braces)).toEqual({ range: [7, 7], isSame: true });
  expect(findQuote(quote, ['(', ...braces])).toEqual({ range: [7, 7], isSame: false });
});

it('takes the nearest of several places that look the same', () => {
  const repeated = Array.from({ length: 5 }, () => ['one();', 'two();', 'three();']).flat();
  const quote = quoteOf(repeated, 8);

  expect(findQuote(quote, ['// New', ...repeated])).toEqual({ range: [9, 9], isSame: true });
});

it('quotes the lines of the version that the comment is under last', () => {
  const versions = { old: ['a', 'b'], new: ['c', 'd', 'e'] };

  const lines = {
    old: [[2, 2]] as const,
    new: [[1, 1] as const, [3, 9] as const],
  };

  const under = (side: 'old' | 'new') =>
    quoteLines(versions, lines, side).map((quote) => [quote.side, quote.line, quote.code]);

  expect(under('new')).toEqual([
    ['old', 2, ['b']],
    ['new', 1, ['c']],
    ['new', 3, ['e']],
  ]);

  const lastUnderOld = under('old').at(-1);

  expect(lastUnderOld).toEqual(['old', 2, ['b']]);
});
