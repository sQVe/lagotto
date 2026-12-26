import { Buffer } from 'node:buffer';

import { expect, test } from 'vitest';

import { changedLines, printOf, withQuiet } from './changedLines.ts';

const read = (...lines: string[]) => {
  const { read: readPart, finish } = changedLines();

  for (const line of lines) {
    readPart(Buffer.from(line + '\n'));
  }

  return finish();
};

const head = [
  'diff --git a/one.ts b/one.ts',
  'index 1111..2222 100644',
  '--- a/one.ts',
  '+++ b/one.ts',
];

const edited = read(...head, '@@ -3,3 +3,3 @@', ' before', '-old', '+new', ' after');

test('reads each removed and added line in order', () => {
  const both = read(...head, '@@ -1 +1,2 @@', '-old', '+new', '+more');

  expect(edited.lines).toHaveLength(2);
  expect(both.lines.slice(0, 2)).toEqual(edited.lines);
  expect(new Set(both.lines).size).toBe(3);
});

test('does not mind where the lines are and what surrounds them', () => {
  const moved = read(
    'diff --git a/one.ts b/one.ts',
    'index 3333..4444 100644',
    '--- a/one.ts',
    '+++ b/one.ts',
    '@@ -90,2 +95,2 @@ class Other',
    '-old',
    ' between',
    '@@ -190,1 +195,1 @@',
    '+new',
  );

  const { lines, rest } = edited;

  expect(moved).toMatchObject({ lines, rest, places: [-90, 195] });
});

test('tells a line that starts with dashes from the header', () => {
  const dashes = read(
    ...head,
    '@@ -1,2 +1 @@',
    '--- a/one.ts',
    '-diff --git a/x b/x',
    '+++ b/one.ts',
  );

  expect(dashes.lines).toHaveLength(3);
  expect(dashes.rest).toBe(edited.rest);
});

test.for([
  ['an edit', ['-old', '+newer']],
  ['another sign', ['+old', '-new']],
  ['another order', ['+new', '-old']],
  ['a space at the end', ['-old', '+new ']],
  ['another line ending', ['-old', '+new\r']],
  ['a final newline that is gone', ['-old', '+new', '\\ No newline at end of file']],
] as const)('sees %s', ([, lines]) => {
  expect(read(...head, '@@ -1 +1 @@', ...lines).lines).not.toEqual(edited.lines);
});

test('numbers the lines of each version', () => {
  const hunks = [
    '@@ -3,3 +3,4 @@',
    ' same',
    '-old',
    '+new',
    '+more',
    ' same',
    '@@ -9,0 +11 @@',
    '+last',
  ];

  expect(read(...head, ...hunks).places).toEqual([-4, 4, 5, 11]);
});

const rename = ['similarity index 90%', 'rename from old.ts', 'rename to one.ts'];
const change = ['@@ -1 +1 @@', '-old', '+new'];

test.for([
  ['a rename', ['diff --git a/old.ts b/one.ts', ...rename, ...change]],
  ['a mode', ['diff --git a/one.ts b/one.ts', 'old mode 100644', 'new mode 100755', ...change]],
] as const)('sees %s', ([, lines]) => {
  expect(read(...lines).lines).toEqual(edited.lines);
  expect(read(...lines).rest).not.toBe(edited.rest);
});

test('does not mind how much of a renamed file is the same', () => {
  const lines = ['diff --git a/old.ts b/one.ts', ...rename, ...change];
  const alike = lines.map((line) => line.replace('90%', '80%'));

  expect(read(...alike)).toEqual(read(...lines));
});

const picture = (id: string) =>
  read('diff --git a/a.png b/a.png', 'index 1111..' + id + ' 100644', 'Binary files differ');

test('knows a file without lines by its content', () => {
  expect(picture('2222')).toEqual(picture('2222'));
  expect(picture('2222').lines).toEqual([]);
  expect(picture('2222').rest).not.toBe(picture('3333').rest);
});

const typed = (id: string) =>
  read(
    'diff --git a/a b/a',
    'deleted file mode 100644',
    'index ' + id + '..0000',
    'Binary files a/a and /dev/null differ',
    'diff --git a/a b/a',
    'new file mode 120000',
    'index 0000..2222',
    '--- /dev/null',
    '+++ b/a',
    '@@ -0,0 +1 @@',
    '+target',
    '\\ No newline at end of file',
  );

test('knows both parts of a file that became a link', () => {
  expect(typed('1111').lines).toHaveLength(1);
  expect(typed('1111').rest).not.toBe(typed('3333').rest);
});

test('reads nothing where Git shows nothing', () => {
  expect(read().lines).toEqual([]);
});

const renamed = (from: string) =>
  read('diff --git a/' + from + ' b/new.ts', 'rename from ' + from, 'rename to new.ts');

const named = (byte: number) => {
  const { read: readPart, finish } = changedLines();

  readPart(Buffer.concat([Buffer.from('diff --git a/'), Buffer.from([byte, 10])]));

  return finish();
};

test('knows two files apart by bytes that are not text', () => {
  expect(named(255)).not.toEqual(named(254));
});

test('knows two old names apart by a space at the end', () => {
  expect(renamed('old ')).not.toEqual(renamed('old'));
});

test('knows what a file holds now, whatever it is compared with', () => {
  const lines = ['@@ -1 +1 @@', '-old', '+new'];
  const { content } = read(...head, ...lines);
  const other = read(head[0] ?? '', 'index 3333..2222 100644', ...lines);

  const added = read(
    head[0] ?? '',
    'new file mode 100644',
    'index 0000..2222',
    '@@ -0,0 +1 @@',
    '+new',
  );

  const mode = read(
    head[0] ?? '',
    'old mode 100644',
    'new mode 100755',
    'index 1111..2222',
    ...lines,
  );

  expect(content).toBeDefined();
  expect(other).toMatchObject({ content, isPlain: true });
  expect(added).toMatchObject({ content, isPlain: false });
  expect(mode.content).not.toBe(content);
  expect(renamed('old').content).toBeUndefined();
});

test('adds the lines that only the diff without whitespace changes shows', () => {
  const whole = read(...head, '@@ -1,2 +1,4 @@', '-a {', '+if {', '+  a {', '+  }', ' }');
  const quiet = read(...head, '@@ -1,2 +1,4 @@', '+if {', '   a {', '   }', '+}');
  const both = withQuiet(whole, quiet);

  expect(both.places).toEqual([-1, 1, 2, 3, 4]);
  expect(both.lines).toEqual([...whole.lines, quiet.lines[1]]);
  expect(both).toMatchObject({ rest: whole.rest, extra: 1 });
  expect(withQuiet(whole, whole)).toBe(whole);
});

test('one fingerprint tells two changes apart, but not where they are or what whitespace hides', () => {
  const changes = { lines: ['a', 'b'], places: [1, 2], rest: 'r' };
  const print = printOf(changes);
  const quiet = { ...changes, lines: ['a', 'b', 'c'], extra: 1 };

  expect(printOf({ ...changes, places: [7, 8] })).toBe(print);
  expect(printOf(quiet)).toBe(print);

  const others = [
    { lines: ['a'] },
    { lines: ['b', 'a'] },
    { rest: 's' },
    { lines: ['a', 'b', 'c'] },
  ];

  for (const other of others) {
    expect(printOf({ ...changes, ...other })).not.toBe(print);
  }
});

test('does not say what the file holds when Git names more than one old version', () => {
  const combined = read(
    'diff --git a/a.png b/a.png',
    'index 1111,2222..3333',
    'Binary files differ',
  );

  expect(combined.content).toBeUndefined();
});
