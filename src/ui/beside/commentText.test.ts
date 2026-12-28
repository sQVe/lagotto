import { expect, test } from 'vitest';

import type { ShownComment, ShownLinesComment } from '../../core/review.ts';
import { commentText, describeAbsence, oneCommentText, placeText } from './commentText.ts';

type Comment = typeof ShownComment.Type;
type LinesComment = typeof ShownLinesComment.Type;

const file = { path: 'src/a.ts', status: 'M' };

const about = (some: Partial<LinesComment>): LinesComment => ({
  kind: 'lines',
  id: 'a',
  index: 0,
  text: 'Why?',
  lines: { old: [], new: [[3, 3]] },
  under: 'new',
  ...some,
});

/** The text of one comment, without the title and the number. */
const copy = (
  comment: Comment,
  code: { readonly old?: string[][]; readonly new?: string[][] } = {},
  own: { path: string; status: string; from?: string } = file,
) => {
  const read = new Map([[comment.id, { old: code.old ?? [], new: code.new ?? [] }]]);
  const text = commentText([comment], { files: [own], branch: 'topic', base: 'main', code: read });

  return text.replace('# Review comments on `topic` (against `main`)\n\n## 1. ', '');
};

const headingOf = (comment: Comment, own?: Parameters<typeof copy>[2]) =>
  copy(comment, {}, own).split('\n')[0];

test('each comment has its place, its code and its text', () => {
  const comments = [about({}), about({ id: 'b', lines: { old: [], new: [[5, 6]] }, text: 'And?' })];

  const code = new Map([
    ['a', { old: [], new: [['one();']] }],
    ['b', { old: [], new: [['two();', '  three();']] }],
  ]);

  expect(commentText(comments, { files: [file], branch: 'topic', base: 'main', code })).toBe(`\
# Review comments on \`topic\` (against \`main\`)

## 1. \`src/a.ts:3\`

\`\`\`ts
one();
\`\`\`

> Why?

## 2. \`src/a.ts:5-6\`

\`\`\`ts
two();
  three();
\`\`\`

> And?
`);
});

test('a comment on characters shows the whole line and then the characters', () => {
  const comment = about({ characters: [2, 6] });

  expect(copy(comment, { new: [['  list,']] })).toBe(
    '`src/a.ts:3:3-6`\n\n```ts\n  list,\n```\n\nSelected: `list`\n\n> Why?\n',
  );
});

test('characters over several lines are a block of their own', () => {
  const comment = about({ lines: { old: [], new: [[10, 11]] }, characters: [7, 4] });
  const text = copy(comment, { new: [['return height', '  - header;']] });

  expect(text).toContain('`src/a.ts:10:8-11.4`\n');
  expect(text).toContain('Selected:\n\n```ts\nheight\n  - \n```\n');
});

test('old and new lines each have a name', () => {
  const comment = about({ lines: { old: [[12, 12]], new: [[39, 40]] } });

  expect(copy(comment, { old: [['gone();']], new: [['one();', 'two();']] })).toBe(
    '`src/a.ts` (old 12, new 39-40)\n\nOld line 12:\n\n```ts\ngone();\n```\n\n' +
      'New lines 39-40:\n\n```ts\none();\ntwo();\n```\n\n> Why?\n',
  );
});

test.each<[string, Partial<LinesComment>]>([
  ['`src/a.ts:3:5`', { characters: [4, 5] }],
  ['`src/a.ts` (old 3)', { lines: { old: [[3, 3]], new: [] }, under: 'old' }],
  [
    '`src/a.ts` (old 3:3-6)',
    { lines: { old: [[3, 3]], new: [] }, under: 'old', characters: [2, 6] },
  ],
  [
    '`src/a.ts` (lines 3, 9-10)',
    {
      lines: {
        old: [],
        new: [
          [3, 3],
          [9, 10],
        ],
      },
    },
  ],
  [
    '`src/a.ts` (lines 3, 9-10, characters 3:7-10.6)',
    {
      lines: {
        old: [],
        new: [
          [3, 3],
          [9, 10],
        ],
      },
      characters: [6, 6],
    },
  ],
  ['A file that is no longer in the review', { index: -1 }],
])('a heading names the place as %s', (heading, some) => {
  expect(headingOf(about(some))).toBe(heading);
});

test('a heading says what happened to the file', () => {
  const old = about({ lines: { old: [[3, 3]], new: [] }, under: 'old' });

  expect(headingOf(old, { path: 'a.ts', status: 'D' })).toBe('`a.ts` (old 3, deleted)');

  expect(headingOf(about({}), { path: 'b.ts', status: 'R', from: 'a.ts' })).toBe(
    '`b.ts:3` (renamed from `a.ts`)',
  );
});

test('a comment on code that changed shows only what it was', () => {
  const text = copy(about({ was: ['one();\ntwo();', 'three();'] }), { new: [['other();']] });

  expect(text).toBe(
    '`src/a.ts:3` (code changed since)\n\nIt was:\n\n```ts\none();\ntwo();\n```\n\n' +
      '```ts\nthree();\n```\n\n> Why?\n',
  );
});

test('a comment whose file has left the review keeps its place and shows what the code was', () => {
  const gone = about({ index: -1, path: 'src/b.ts', was: ['one();'] });

  expect(copy(gone)).toBe(
    '`src/b.ts:3` (no longer in the review)\n\nIt was:\n\n```ts\none();\n```\n\n> Why?\n',
  );
});

test('a comment whose file the chosen base also has does not say that it was edited', () => {
  expect(describeAbsence({ base: 'main' })).toBe('no longer in the review');

  expect(describeAbsence({ base: 'feat/parent', defaultBase: 'main' })).toBe(
    'not changed since feat/parent',
  );
});

test('Markdown in the code or in the comment stays inside it', () => {
  const comment = about({ text: '# Two things\n\n- one\n```\nleft open\n', characters: [0, 3] });

  expect(copy(comment, { new: [['`a` ```']] }, { path: 'a`b.md', status: 'M' })).toBe(
    '``a`b.md:3:1-3``\n\n````md\n`a` ```\n````\n\nSelected: `` `a` ``\n\n' +
      '> # Two things\n>\n> - one\n> ```\n> left open\n',
  );
});

test.each<[string, Comment, Parameters<typeof copy>[2], string]>([
  [
    'the file',
    about({}),
    { path: 'a.ts\n\n# Title\n\nx.ts', status: 'M' },
    '`a.ts\uFFFD\uFFFD# Title\uFFFD\uFFFDx.ts:3`',
  ],
  [
    'the file before a rename',
    about({}),
    { path: 'b.ts', status: 'R', from: 'a.ts\r\r# Title\r\nx.ts' },
    '`b.ts:3` (renamed from `a.ts\uFFFD\uFFFD# Title\uFFFD\uFFFDx.ts`)',
  ],
  [
    'a file that has left the review',
    { kind: 'file', id: 'a', index: -1, path: 'a.ts\n# Title', text: 'Why?' },
    file,
    '`a.ts\uFFFD# Title` (whole file, no longer in the review)',
  ],
])('line breaks in the name of %s stay in the heading', (_, comment, own, heading) => {
  expect(headingOf(comment, own)).toBe(heading);
});

test.each([
  ['long', 'src/' + 'a/'.repeat(2000) + 'b.ts'],
  ['accented', 'résumé/日本語.ts'],
  ['spaced', 'my file  2.ts'],
  ['emoji', '👩‍💻/🦊.ts'],
])('a heading keeps the whole of a name that is %s', (_, path) => {
  expect(headingOf(about({}), { path, status: 'M' })).toBe('`' + path + ':3`');
});

test('selected characters with an old line break in them are a block of their own', () => {
  const comment = about({ characters: [0, 13] });

  expect(copy(comment, { new: [['one;\r\r# Title;']] })).toContain(
    '\n\nSelected:\n\n```ts\none;\r\r# Title\n```\n\n> Why?\n',
  );
});

test('long code is shortened, and says by how much', () => {
  const lines = Array.from({ length: 25 }, (_, place) => 'line' + place);
  const many = copy(about({ lines: { old: [], new: [[1, 25]] } }), { new: [lines] });

  expect(many).toContain('line4\n… (15 lines left out)\nline20\n');
  expect(many).not.toContain('line5\n');

  const long = 'a'.repeat(1000) + 'here' + 'b'.repeat(1000);
  const one = copy(about({ characters: [1000, 1004] }), { new: [[long]] });

  expect(one).toContain(
    '… ' + 'a'.repeat(100) + 'here' + 'b'.repeat(196) + ' … (1704 characters left out)',
  );

  expect(one).toContain('Selected: `here`');
});

test('without the code, the comments and their places are still there', () => {
  const review = { files: [file], branch: 'topic', base: 'main', code: new Map() };

  expect(commentText([about({})], review)).toContain(
    '## 1. `src/a.ts:3`\n\nLagotto could not read this code.\n\n> Why?\n',
  );
});

test('keeps the space before the first words, which can mean code', () => {
  const text = copy(about({ text: ' \n\n    # literal\n\nWhy?\n\n' }));

  expect(text).toMatch(/\n\n> {5}# literal\n>\n> Why\?\n$/u);
});

test('a comment on the whole review names no file and quotes no code', () => {
  expect(copy({ kind: 'review', id: 'a', text: 'Good split.' })).toBe(
    'The whole review\n\n> Good split.\n',
  );
});

test('a comment on a whole file names the file and quotes no code', () => {
  const comment = { kind: 'file' as const, id: 'a', index: 0, text: 'Move this.' };
  const renamed = { path: 'b.ts', status: 'R', from: 'a.ts' };

  expect(copy(comment)).toBe('`src/a.ts` (whole file)\n\n> Move this.\n');
  expect(headingOf(comment, renamed)).toBe('`b.ts` (whole file, renamed from `a.ts`)');

  expect(copy({ ...comment, index: -1, path: 'src/b.ts' })).toBe(
    '`src/b.ts` (whole file, no longer in the review)\n\n> Move this.\n',
  );
});

test.for([
  [
    'lines',
    { lines: { old: [], new: [[17, 18]] }, under: 'new' },
    { old: [], new: [['const a = 1;', 'const b = 2;']] },
    'src/a.ts:17-18',
    '`src/a.ts:17-18`\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n\n',
  ],
  [
    'removed and added lines',
    { lines: { old: [[4, 4]], new: [[5, 5]] }, under: 'new' },
    { old: [['old();']], new: [['new();']] },
    'src/a.ts (old 4, new 5)',
    '`src/a.ts` (old 4, new 5)\n\nOld line 4:\n\n```ts\nold();\n```\n\nNew line 5:\n\n```ts\nnew();\n```\n\n',
  ],
] as const)('a place with %s has room for a question below it', ([, covered, code, name, text]) => {
  expect(placeText(covered, file, code)).toEqual({ name, text });
});

test('a comment alone has its place, its code and its text', () => {
  const comment = about({});
  const code = new Map([['a', { old: [], new: [['one();']] }]]);
  const review = { files: [file], branch: 'topic', base: 'main', code };

  expect(oneCommentText(comment, review).text).toBe(
    '`src/a.ts:3`\n\n```ts\none();\n```\n\n> Why?\n',
  );
});
