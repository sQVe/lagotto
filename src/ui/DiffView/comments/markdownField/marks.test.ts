import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { commentMarkdown } from './language.ts';
import { marksIn } from './marks.ts';

const read = (text: string, cursor?: number) => {
  const at = cursor === undefined ? {} : { selection: { anchor: cursor } };
  const state = EditorState.create({ doc: text, extensions: commentMarkdown, ...at });

  return marksIn(state, { from: 0, to: text.length }, cursor !== undefined);
};

const instead = new Map([
  ['bullet', '•'],
  ['task', '☐'],
]);

/** What is left on screen. A bullet or a checkbox is drawn in place of its marker. */
const shown = (text: string, cursor?: number) => {
  const gone = read(text, cursor).filter(({ kind }) => !['style', 'line'].includes(kind));

  return gone
    .toSorted((a, b) => b.from - a.from)
    .reduce(
      (left, { kind, from, to }) =>
        left.slice(0, from) + (instead.get(kind) ?? '') + left.slice(to),
      text,
    );
};

const styled = (text: string) =>
  read(text).flatMap((mark) =>
    mark.kind === 'style' || mark.kind === 'line'
      ? [[mark.name, text.slice(mark.from, mark.to)]]
      : [],
  );

test.for([
  ['Use **one** _rate_', 'Use one rate'],
  ['~~No~~ yes', 'No yes'],
  ['Call `sum(a)` once', 'Call sum(a) once'],
  ['See [the docs](https://example.com "Docs") first', 'See the docs first'],
  ['[https://example.com/a](https://example.com/b)', 'https://example.com/a'],
  ['## Why', 'Why'],
  ['> Quoted', 'Quoted'],
  ['- one\n- two', '•one\n•two'],
  ['1. one\n2. two', '1. one\n2. two'],
  ['- [ ] test it', '☐ test it'],
  ['```ts\nconst a = 1;\n```', '\nconst a = 1;\n'],
  [String.raw`2 \* 3`, '2 * 3'],
  ['Above\n\n---', 'Above\n\n'],
])('hides the markers of %j', ([text = '', expected]) => {
  expect(shown(text)).toBe(expected);
});

test.for([
  'Why is rows[0] not checked?',
  'Is a_b_c * 2 < d * 3?',
  '![screenshot](https://example.com/a.png)',
  'See https://example.com/a_b_c',
  'See [https://example.com/a]',
  'See [the docs at https://example.com/a and a@example.com]',
  'See [https://example.com/a][1]',
])('leaves %j as it is written', (text) => {
  expect(shown(text)).toBe(text);
});

test('shows only the markers around the cursor', () => {
  const text = '**one** and **two**';

  expect(shown(text, 3)).toBe('**one** and two');
  expect(shown(text, 9)).toBe('one and two');
  expect(shown(text, 7)).toBe('**one** and two');
});

test('shows both fences while the cursor is in the code between them', () => {
  const text = '```ts\nlet a;\n```\n\nAfter';

  expect(shown(text, 8)).toBe(text);
  expect(shown(text, text.length)).toBe('\nlet a;\n\n\nAfter');
});

test('styles what the markers are about', () => {
  expect(styled('**one** `two` ~~three~~ _four_ [five](six)')).toEqual([
    ['strong', '**one**'],
    ['code', '`two`'],
    ['strike', '~~three~~'],
    ['emphasis', '_four_'],
    ['link', '[five](six)'],
  ]);
});

test('styles every line of a block of code', () => {
  expect(styled('a\n```\nb\n\nc\n```')).toEqual([
    ['codeFirst', '```'],
    ['codeLine', 'b'],
    ['codeLine', ''],
    ['codeLine', 'c'],
    ['codeLast', '```'],
  ]);
});

test('takes a dash below a paragraph for the start of a list, not for a heading', () => {
  expect(styled('Two things:\n-')).not.toContainEqual(['heading', 'Two things:']);
});

test('says whether a task is done', () => {
  const tasks = read('- [x] one\n- [ ] two').filter(({ kind }) => kind === 'task');

  expect(tasks).toEqual([
    { kind: 'task', from: 0, to: 5, done: true },
    { kind: 'task', from: 10, to: 15, done: false },
  ]);
});

test.for([
  '- intro\n\n  [ ] later',
  '-\n  [ ] later',
  '- [x](https://example.com/a\n"T") b',
  '[docs](https://example.com/a\n"title")',
  '[a\nb](/data/attachments/' + '0a'.repeat(16) + '/a.log)',
])('draws nothing in place of the end of a line in %j', (text) => {
  const across = read(text).filter(
    ({ kind, from, to }) =>
      !['style', 'line'].includes(kind) && text.slice(from, to).includes('\n'),
  );

  expect(across).toEqual([]);
});

const folder = '/home/a/data/attachments/' + '0a'.repeat(16) + '/';

test('takes a link to an attached file as one thing, also at the cursor', () => {
  const picture = '![shot_1_.png](' + folder + 'shot_1_.png)';
  const file = '[a.log](<' + folder + 'a.log>)';
  const text = picture + ' ' + file;

  const attached = [
    {
      kind: 'attachment',
      from: 0,
      to: picture.length,
      path: folder + 'shot_1_.png',
      name: 'shot_1_.png',
      isPicture: true,
    },
    {
      kind: 'attachment',
      from: picture.length + 1,
      to: text.length,
      path: folder + 'a.log',
      name: 'a.log',
      isPicture: false,
    },
  ];

  expect(read(text)).toEqual(attached);
  expect(read(text, 3)).toEqual(attached);
});

test('leaves an exclamation mark before a file that is no picture', () => {
  const file = '[a.log](' + folder + 'a.log)';

  expect(read('Look!' + file)).toEqual([
    {
      kind: 'attachment',
      from: 5,
      to: 5 + file.length,
      path: folder + 'a.log',
      name: 'a.log',
      isPicture: false,
    },
  ]);
});
