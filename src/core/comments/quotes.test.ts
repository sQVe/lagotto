import { expect, it } from 'vitest';

import { findQuote, quoteLines, codeAt } from './quotes.ts';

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
    name: 'stays at a repeated line when most code around it is new',
    at: [10, 10],
    now: file.with(7, 'const third = () => {'),
    found: { range: [10, 10], isSame: true },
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

const suite = code(`it('adds', () => {
  const cart = open();
  cart.add(book);
  expect(cart.total).toBe(5);
  cart.close();
});

it('adds twice', () => {
  const cart = open();
  cart.add(book);
  expect(cart.total).toBe(5);
  cart.close();
});`);

it('does not take code that always read the same for the lines that changed', () => {
  const quote = quoteOf(suite, 11);
  const fixed = suite.with(10, '  expect(cart.total).toBe(10);');

  expect(findQuote(quote, fixed)).toEqual({ range: [11, 11], isSame: false });
  expect(findQuote(quote, suite.slice(0, 6)).isSame).toBe(false);
  expect(findQuote(quote, ['// New', ...suite])).toEqual({ range: [12, 12], isSame: true });
});

const fixedSuite = suite.with(10, '  expect(cart.total).toBe(9);');

it.each([
  ['a line is added above', suite.toSpliced(10, 0, '  // Now'), [12, 12], true],
  ['the line above changes', suite.with(9, '  cart.add(two);'), [11, 11], true],
  [
    'it changes and another copy is added',
    [...fixedSuite, '', ...suite.slice(0, 6)],
    [11, 11],
    false,
  ],
  ['it changes with the line above', fixedSuite.with(9, '  cart.add(two);'), [11, 11], false],
  ['it changes and lines are added at the top', ['', '', '', ...fixedSuite], [14, 14], false],
] as const)('stays with its own copy of repeated code when %s', (_, now, range, isSame) => {
  const quote = quoteOf(suite, 11);

  expect(findQuote(quote, now)).toEqual({ range, isSame });
});

const record = ['  - type: number', '    width: 80', '    align: right', '    sortable: true'];
const records = Array.from({ length: 12 }, () => record).flat();

it('stays in its own one of many equal parts when the line above changes', () => {
  const quote = quoteOf(records, 26);

  expect(findQuote(quote, records.with(24, '  - type: text'))).toEqual({
    range: [26, 26],
    isSame: true,
  });
});

const rules = code(`&:hover {
  color: red;
  background: grey;
}

&:active {
  color: red;
}

&::after {
  content: '';
}`);

it('goes with its own part when two that share a line change places', () => {
  const swapped = [...rules.slice(5, 9), ...rules.slice(0, 5), ...rules.slice(9)];

  expect(findQuote(quoteOf(rules, 7), swapped)).toEqual({ range: [2, 2], isSame: true });
});

it('does not take a new copy elsewhere for a commented one that is gone', () => {
  const others = Array.from({ length: 30 }, (_, index) => `const value${index} = read(${index});`);

  const drop = ['const drop = () => {', '  clear();', '};'];
  const guarded = drop.toSpliced(1, 0, '  if (isEmpty) {', '    return;', '  }');

  const keep = [
    'const keep = (all) => {',
    '  if (!picked) {',
    '    return;',
    '  }',
    '  store(all);',
  ];

  const rewritten = ['const keep = (rows) => {', '  picked = rows.find(isKept);'];
  const last = ['if (!page) {', '    return;', '  }'];
  const lines = [...drop, ...others, ...keep, ...others.toReversed(), ...last];
  const now = [...guarded, ...others, ...rewritten, ...others.toReversed(), ...last];

  expect(findQuote(quoteOf(lines, 36), now).isSame).toBe(false);
});

const calls = code(`it('checks one', () => {
  open({
    whileTyping: false,
    whileModal: false,
    ...modifiers,
  });
  open({
    whileTyping: false,
    whileModal: false,
    ...modifiers,
  });
});`);

it('stays between the same lines as before, and not at the first place like it', () => {
  const quote = quoteOf(calls, 9);
  const edited = calls.with(7, '    whileTyping: true,');

  expect(findQuote(quote, edited)).toEqual({ range: [9, 9], isSame: true });
});

it('finds the place of changed lines from the code below when that above changed too', () => {
  const numbered = Array.from({ length: 100 }, (_, line) => 'row ' + (line + 1));
  const quote = quoteOf(numbered, 30);
  const edited = numbered.with(28, 'one').with(29, 'two');
  const added = Array.from({ length: 20 }, () => 'new');

  expect(findQuote(quote, [...added, ...edited])).toEqual({ range: [50, 50], isSame: false });
  expect(findQuote(quote, edited.slice(10))).toEqual({ range: [20, 20], isSame: false });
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

const settings = code(`api:
  host: example
  timeout: 30
  retries: 2
log:
  level: info`);

it('does not follow a line to new code elsewhere when another took its place', () => {
  const quote = quoteOf(settings, 3);
  const added = ['db:', '  pool: 4', '  timeout: 30'];

  expect(findQuote(quote, [...settings.with(2, '  timeout: 60'), ...added])).toEqual({
    range: [3, 3],
    isSame: false,
  });
});

it('follows a line that moved elsewhere in the file', () => {
  const moved = [...settings.toSpliced(2, 1), 'db:', '  timeout: 30'];

  expect(findQuote(quoteOf(settings, 3), moved)).toEqual({ range: [7, 7], isSame: true });
});

const quoteText = (lines: readonly string[], line: number, text: string) => {
  const from = (lines[line - 1] ?? '').indexOf(text);
  const covered = { old: [], new: [[line, line] as const] };
  const versions = { old: [], new: lines };
  const [quote] = quoteLines(versions, covered, 'new', [from, from + text.length]);

  if (!quote) {
    throw new Error('Nothing quoted');
  }

  return quote;
};

const priced = code(`const total = add(price, tax);
report(total);
return total;`);

const textCases: readonly {
  readonly name: string;
  readonly text?: string;
  readonly now: readonly string[];
  readonly found: ReturnType<typeof findQuote>;
}[] = [
  {
    name: 'keeps the characters of a line that others pushed down',
    now: ['', ...priced],
    found: { range: [2, 2], isSame: true, characters: [14, 29] },
  },
  {
    name: 'follows the characters when the rest of their line changes',
    now: priced.with(0, 'const sum = 2 * add(price, tax);'),
    found: { range: [1, 1], isSame: true, characters: [16, 31] },
  },
  {
    name: 'says that the line changed when the characters did',
    now: priced.with(0, 'const total = add(price, 0);'),
    found: { range: [1, 1], isSame: false },
  },
  {
    name: 'does not choose between characters that are there twice now',
    now: priced.with(0, 'const total = add(price, tax) + add(price, tax);'),
    found: { range: [1, 1], isSame: false },
  },
  {
    name: 'does not take a part of a longer word for the word',
    text: 'tax',
    now: priced.with(0, 'const total = add(price, taxes);'),
    found: { range: [1, 1], isSame: false },
  },
  {
    name: 'follows a word beside a longer one that holds it',
    text: 'tax',
    now: priced.with(0, 'const total = add(taxes, tax);'),
    found: { range: [1, 1], isSame: true, characters: [25, 28] },
  },
];

it.each(textCases)('$name', ({ text = 'add(price, tax)', now, found }) => {
  expect(findQuote(quoteText(priced, 1, text), now)).toEqual(found);
});

it('does not guess which of two equal parts of a line is left', () => {
  const lines = ['start();', 'swap(size, size);', 'stop();'];

  expect(findQuote(quoteText(lines, 2, 'size'), lines.with(1, 'swap(size);')).isSame).toBe(false);
});

it('does not take the same word in the edited line below for its own', () => {
  const lines = code(`if (isOpen) {
  send(id);
  log(id);
  done();
}
if (isShut) {
  log(id);
}`);

  const edited = lines.toSpliced(1, 2, '  log(id, now);');

  expect(findQuote(quoteText(lines, 2, 'id'), edited).isSame).toBe(false);
});

it('takes a letter and its separate accent for one letter', () => {
  const edited = priced.with(0, 'const total = add(cafe\u0301, tax);');
  const lines = priced.with(0, 'const total = add(cafe, tax);');

  expect(findQuote(quoteText(lines, 1, 'cafe'), edited).isSame).toBe(false);
});

it('does not take the characters of another copy for its own', () => {
  const gone = [...suite.slice(0, 6), ...suite.slice(12)];

  expect(findQuote(quoteText(suite, 11, 'toBe(5)'), gone).isSame).toBe(false);
});

it('keeps what was selected from the middle of one line to the middle of another', () => {
  const lines = { old: [], new: [[1, 2] as const] };
  const [quote] = quoteLines({ old: [], new: priced }, lines, 'new', [14, 6]);
  const now = priced.with(0, 'let total = add(price, tax);').with(1, 'report(sum);');

  expect(quote && findQuote(quote, now)).toEqual({
    range: [1, 2],
    isSame: true,
    characters: [12, 6],
  });
});

it('quotes whole lines when every character of them was selected', () => {
  const lines = { old: [], new: [[2, 2] as const] };
  const versions = { old: [], new: priced };

  expect(quoteLines(versions, lines, 'new', [0, 14])).toEqual(quoteLines(versions, lines, 'new'));
});

it('leaves out lines that were added beside the characters', () => {
  const now = suite.toSpliced(10, 1, '  // In euros', '  expect(cart.sum).toBe(5);');

  expect(findQuote(quoteText(suite, 11, 'toBe(5)'), now)).toEqual({
    range: [12, 12],
    isSame: true,
    characters: [19, 26],
  });
});

it.each([
  ['nothing', [4, 4]],
  ['characters from right to left', [7, 4]],
] as const)('quotes the whole line when %s was selected', (_, characters) => {
  const lines = { old: [], new: [[2, 2] as const] };
  const versions = { old: [], new: priced };

  expect(quoteLines(versions, lines, 'new', characters)).toEqual(
    quoteLines(versions, lines, 'new'),
  );
});

it('does not look for characters when a saved comment has none', () => {
  const quote = { ...quoteOf(priced, 2), from: 4, to: 4 };

  expect(findQuote(quote, priced.with(1, 'report(sum);')).isSame).toBe(false);
});

it('does not move to a similar block when the commented one is gone', () => {
  const books = suite.with(3, '  expect(cart.books).toBe(5);');
  const both = books.with(10, '  expect(cart.pens).toBe(5);');

  expect(findQuote(quoteText(both, 11, 'toBe(5)'), both.slice(0, 6)).isSame).toBe(false);
});

it('does not move to the next line when that has the same text and both changed', () => {
  const lines = ['start();', 'const user = load();', 'save(user);', 'stop();'];
  const now = ['start();', 'save(user, now);', 'stop();'];

  expect(findQuote(quoteText(lines, 2, 'user'), now).isSame).toBe(false);
});

it.each(['  timeout: 0.30', '  timeout: -30', '  timeout: 30.5'])(
  'says that a number changed when it is now in “%s”',
  (line) => {
    expect(findQuote(quoteText(settings, 3, '30'), settings.with(2, line)).isSame).toBe(false);
  },
);

it('follows a line that occurs once when lines are added on both sides of it', () => {
  const now = settings.toSpliced(2, 1, '  port: 80', '  timeout: 30', '  secure: true');

  expect(findQuote(quoteOf(settings, 3), now)).toEqual({ range: [4, 4], isSame: true });
});

it('does not move to the line above when that has the same text and both changed', () => {
  const lines = ['start();', 'load(user);', 'save(user);', 'stop();'];
  const now = ['start();', 'load(user, now);', 'stop();'];

  expect(findQuote(quoteText(lines, 3, 'user'), now).isSame).toBe(false);
});

it('stays with the last line when another is added right above it', () => {
  const lines = ['const total = add(price, tax);', 'return total;'];
  const now = lines.toSpliced(1, 0, 'log(total);');

  expect(findQuote(quoteOf(lines, 2), now)).toEqual({ range: [3, 3], isSame: true });

  expect(findQuote(quoteText(lines, 2, 'total'), now)).toEqual({
    range: [3, 3],
    isSame: true,
    characters: [7, 12],
  });
});

it('does not follow a line into a copy of its block when its own line changed', () => {
  const block = ['  host: example', '  timeout: 30', '  retries: 2'];
  const lines = ['production:', ...block, '  region: eu'];
  const copied = ['staging:', ...block, '  region: us', ''];
  const now = [...copied, ...lines.with(2, '  timeout: 60')];

  expect(findQuote(quoteOf(lines, 3), now)).toEqual({ range: [9, 9], isSame: false });
  expect(findQuote(quoteText(lines, 3, '30'), now)).toEqual({ range: [9, 9], isSame: false });
});

it('stays with its line when both neighbours change and a similar block does not', () => {
  const lines = suite.with(10, '  expect(cart.total).toBe(9);');
  const now = lines.with(9, '  cart.add(pen);').with(11, '  cart.close(true);');

  expect(findQuote(quoteOf(lines, 11), now)).toEqual({ range: [11, 11], isSame: true });
});

it('follows characters while the other line that has them is untouched', () => {
  const lines = ['const user = load();', 'start(1);', 'save(user);', 'stop();'];
  const now = ['const user = load();', 'start(2);', 'save(user, now);', 'stop();'];

  expect(findQuote(quoteText(lines, 3, 'user'), now)).toMatchObject({ isSame: true });
});

it('does not take characters from an added line while the whole line is elsewhere', () => {
  const lines = ['open();', 'read();', 'save(user);', 'close();', 'end();'];
  const now = ['open();', 'read();', 'log(user);', 'close();', 'end();', 'save(user);'];

  expect(findQuote(quoteText(lines, 3, 'user'), now)).toEqual({ range: [3, 3], isSame: false });
});

it.each([
  ['x - 30', 'y - 30'],
  ['wait(x-30)', 'wait(y - 30)'],
  ['range(1..30)', 'range(1 .. 30)'],
])('still finds the number of “%s” in “%s”', (before, now) => {
  const lines = settings.with(2, before);

  expect(findQuote(quoteText(lines, 3, '30'), settings.with(2, now)).isSame).toBe(true);
});

const thirty = Array.from({ length: 30 }, (_, line) => `const v${line + 1} = go(${line + 1});`);
const imports = Array.from({ length: 12 }, (_, line) => `import { a${line} } from './a.ts';`);

/** Puts the lines from the first to the last one in a block, as an author does. */
const wrap = (lines: readonly string[], from: number, to: number) => {
  const [indent] = /^\s*/u.exec(lines[from - 1] ?? '') ?? [''];
  const inside = lines.slice(from - 1, to).map((line) => (line === '' ? '' : '  ' + line));

  return lines.toSpliced(from - 1, inside.length, indent + 'if (ready) {', ...inside, indent + '}');
};

const tabbed = wrap(thirty, 4, 24).map((line) => line.replace('  ', '\t'));
const outer = ['one();', 'if (a) {', '  go();', '}', 'two();', 'go();', 'three();'];

it.each([
  ['a block', thirty, [14, 15], wrap(thirty, 4, 24), [15, 16]],
  ['a block below new lines', thirty, [14, 15], [...imports, ...wrap(thirty, 4, 24)], [27, 28]],
  ['a block of its own', thirty, [14, 15], [...imports, ...wrap(thirty, 14, 15)], [27, 28]],
  ['a block that is still changing', thirty, [14, 15], wrap(thirty.with(9, ''), 4, 24), [15, 16]],
  [
    'a block beside other new lines',
    file,
    [9, 9],
    wrap(file.toSpliced(8, 0, '', ''), 8, 13),
    [12, 12],
  ],
  [
    'a block elsewhere',
    thirty,
    [15, 15],
    [...thirty.toSpliced(9, 11), ...wrap(thirty.slice(9, 20), 1, 11)],
    [26, 26],
  ],
  ['a block around its brace', file, [6, 6], wrap(file, 3, 11), [7, 7]],
  ['less indent', wrap(thirty, 4, 24), [15, 16], thirty.toSpliced(3, 1), [13, 14]],
  ['tabs', wrap(thirty, 4, 24), [15, 16], ['', ...tabbed], [16, 17]],
  ['a block, and its indent went to another line', outer, [3, 3], wrap(outer, 1, 7), [4, 4]],
] as const)('stays with code that got %s, and says that it changed', (_, lines, at, now, range) => {
  expect(findQuote(quoteOf(lines, at[0], at[1]), now)).toEqual({ range, isSame: false });
});

const part = thirty.slice(0, 8);
const deeper = [...part, ...part.map((line) => '  ' + line)];
const twice = [...wrap(thirty, 1, 30), ...wrap(thirty, 1, 30)];
const changed = [...thirty.with(13, 'other();'), ...wrap(thirty, 1, 30)];
const removed = [...thirty.toSpliced(13, 1), ...wrap(thirty, 1, 30)];

it.each([
  ['it is gone and its copy has another indent', deeper, 10, deeper.toSpliced(9, 1), 9],
  ['there are two copies with it', thirty, 14, twice, 14],
  ['it is changed and has a copy', thirty, 14, changed, 14],
  ['it is gone and has a copy', thirty, 14, removed, 13],
] as const)('does not follow another indent when %s', (_, lines, at, now, line) => {
  expect(findQuote(quoteOf(lines, at), now)).toEqual({ range: [line, line], isSame: false });
});

it('stays with its own line when only its indented copy has all the code around it', () => {
  const now = [...thirty.with(15, 'other();'), ...wrap(thirty, 1, 30)];

  expect(findQuote(quoteOf(thirty, 14), now)).toEqual({ range: [14, 14], isSame: true });
});

it('reads the whole lines of each range', () => {
  const lines = {
    old: [[1, 1] as const],
    new: [[3, 4] as const, [8, 8] as const],
  };

  expect(codeAt({ old: ['gone();'], new: file }, lines)).toEqual({
    old: [['gone();']],
    new: [['const first = () => {', '  prepare();'], ['const second = () => {']],
  });
});
