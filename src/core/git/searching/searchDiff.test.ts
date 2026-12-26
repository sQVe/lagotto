import { Buffer } from 'node:buffer';

import { it } from '@effect/vitest';
import { Effect, Exit } from 'effect';
import { expect } from 'vitest';

import { textPattern } from '../../textPattern.ts';
import { indexPatch } from '../pages/pages.ts';
import type { PatchIndex } from '../pages/pages.ts';
import type { Readable } from '../pages/snapshot.ts';
import { searchDiff } from './searchDiff.ts';

const changed = [
  'diff --git a/a.ts b/a.ts',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -1,4 +1,4 @@',
  ' const first = 1;',
  '-const retry = 5;',
  '-const old = retry;',
  '+const limit = 5;',
  '+const next = limit + limit;',
  ' use(first);',
  '@@ -40,2 +40,3 @@ retry in a hunk header',
  ' end(retry);',
  '+  finish(Retry);',
  '\\ No newline at end of file',
  '',
].join('\n');

const added = [
  'diff --git a/b.ts b/b.ts',
  'new file mode 100644',
  '--- /dev/null',
  '+++ b/b.ts',
  '@@ -0,0 +1,2 @@',
  '+retry();',
  '+retry(); retry();',
  '',
].join('\n');

const fileWith = (data: Buffer): Readable => ({
  read: (into, { position = 0 } = {}) => Effect.sync(() => data.copy(into, 0, Number(position))),
});

const snapshot = (...patches: string[]) => {
  const index: PatchIndex = { files: [], slices: [] };
  let end = 0;

  for (const patch of patches) {
    const parser = indexPatch(['M', 'file'], index.files, index.slices, end);

    parser.push(Buffer.from(patch));
    end = parser.finish();
  }

  const data = Buffer.from(patches.join(''));

  return { ...index, fileOf: () => fileWith(data) };
};

const search = (
  query: string,
  { patches = [changed, added], files = [0, 1], limit = 1000, current = true, hidden = '' } = {},
) => {
  const taken = snapshot(...patches);
  const old = Buffer.from(hidden);

  // The first file hides these lines between its two changes.
  const opened = {
    ranges: [{ old: 5, next: 5, start: 0, end: old.length }],
    copy: fileWith(old),
  };

  return searchDiff(taken, {
    pattern: textPattern(query),
    files,
    limit,
    isCurrent: () => current,
    drawn: (file) => taken.files[file],
    opened: (file) => Effect.sync(() => (file === 0 && hidden !== '' ? opened : undefined)),
  });
};

it.effect('finds added, removed and unchanged lines, but no headers', () =>
  Effect.gen(function* () {
    const { lines, more } = yield* search('retry', { files: [0] });

    expect(more).toBe(false);

    expect(lines).toEqual([
      {
        file: 0,
        kind: 'removed',
        line: 2,
        places: [
          [0, 1],
          [0, 1],
        ],
        count: 1,
        starts: [6],
        excerpt: ['const ', 'retry', ' = 5;'],
      },
      {
        file: 0,
        kind: 'removed',
        line: 3,
        places: [
          [0, 2],
          [0, 2],
        ],
        count: 1,
        starts: [12],
        excerpt: ['const old = ', 'retry', ';'],
      },
      {
        file: 0,
        kind: 'unchanged',
        line: 40,
        places: [
          [1, 0],
          [1, 0],
        ],
        count: 1,
        starts: [4],
        excerpt: ['end(', 'retry', ');'],
      },
      {
        file: 0,
        kind: 'added',
        line: 41,
        places: [
          [1, 1],
          [1, 1],
        ],
        count: 1,
        starts: [9],
        excerpt: ['finish(', 'Retry', ');'],
      },
    ]);
  }),
);

it.effect('gives a line the same row as the stop of its change', () =>
  Effect.gen(function* () {
    const index = snapshot(changed);
    const { lines } = yield* search('const retry', { files: [0] });
    const last = yield* search('finish', { files: [0] });
    const found = [...lines, ...last.lines];
    const file = index.files[0];

    const rowsOf = (column: 0 | 1, pages: readonly number[] = []) =>
      found.map(({ places }) => {
        const [page, row] = places?.[column] ?? [0, 0];

        return pages.slice(0, page).reduce((above, rows) => above + rows, row);
      });

    expect(rowsOf(0, file?.pages)).toEqual(file?.stops?.map(([row]) => row));
    expect(rowsOf(1, file?.unified?.pages)).toEqual(file?.unified?.stops?.map(([row]) => row));
  }),
);

it.effect('finds hidden code that is open, between the changes around it', () =>
  Effect.gen(function* () {
    const hidden = 'open();\nretry(retry);\nretry()';
    const { lines } = yield* search('retry', { files: [0], hidden });

    expect(lines.map(({ kind, line, count }) => [kind, line, count])).toEqual([
      ['removed', 2, 1],
      ['removed', 3, 1],
      ['unchanged', 6, 2],
      ['unchanged', 7, 1],
      ['unchanged', 40, 1],
      ['added', 41, 1],
    ]);

    expect(lines[2]).not.toHaveProperty('places');

    const some = yield* search('retry', { hidden, limit: 3 });

    expect(some.lines.map(({ line, count }) => [line, count])).toEqual([
      [2, 1],
      [3, 1],
      [6, 1],
    ]);

    expect(some.more).toBe(true);
  }),
);

it.effect('looks through the files in the order given, and only those', () =>
  Effect.gen(function* () {
    const both = yield* search('retry', { files: [1, 0] });
    const one = yield* search('retry', { files: [1] });

    expect(both.lines.map(({ file }) => file)).toEqual([1, 1, 0, 0, 0, 0]);
    expect(one.lines.map(({ count }) => count)).toEqual([1, 2]);
  }),
);

it.effect.each([
  { limit: 3, counts: [1, 2], more: false },
  { limit: 2, counts: [1, 1], more: true },
  { limit: 1, counts: [1], more: true },
])('stops after $limit matches', ({ limit, counts, more }) =>
  Effect.gen(function* () {
    const found = yield* search('retry', { files: [1], limit });

    expect(found.lines.map(({ count }) => count)).toEqual(counts);
    expect(found.lines.map(({ starts }) => starts.length)).toEqual(counts);
    expect(found.more).toBe(more);
  }),
);

it.effect('finds text on both sides of a chunk without losing characters', () =>
  Effect.gen(function* () {
    const wide = 'åäöéü🚀'.repeat(8000);
    const patch = `diff --git a/w b/w\n@@ -0,0 +1,3 @@\n+${wide}needle${wide}\n+x\n+needle\n`;
    const { lines } = yield* search('needle', { patches: [patch], files: [0] });

    expect(lines.map(({ line, places }) => [line, places?.[0]])).toEqual([
      [1, [0, 0]],
      [3, [0, 2]],
    ]);

    expect(lines[0]?.excerpt.join('')).toMatch(/^…\P{Surrogate}+needle\P{Surrogate}+$/u);
  }),
);

it.effect('stops when it is out of date', () =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(search('retry', { current: false }));

    expect(Exit.isFailure(exit)).toBe(true);
  }),
);

it.effect('counts the row from its page, also after a note about a missing newline', () =>
  Effect.gen(function* () {
    const removed = '-old\n'.repeat(96);
    const note = '\\ No newline at end of file\n';
    const patch = `diff --git a/n b/n\n@@ -1,96 +1 @@\n${removed}${note}+needle\n`;
    const { lines } = yield* search('needle', { patches: [patch], files: [0] });

    expect(lines[0]?.places).toEqual([
      [0, 0],
      [1, 0],
    ]);
  }),
);

it.effect('sends only the start of a long match', () =>
  Effect.gen(function* () {
    const long = 'x'.repeat(5000);
    const patch = `diff --git a/n b/n\n@@ -0,0 +1 @@\n+${long}\n`;
    const { lines } = yield* search(long, { patches: [patch], files: [0] });

    expect(lines[0]?.excerpt[1]).toHaveLength(160);
  }),
);
