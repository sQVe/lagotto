import { Buffer } from 'node:buffer';

import { it } from '@effect/vitest';
import { Effect, Exit } from 'effect';
import { expect } from 'vitest';

import { textPattern } from '../textPattern.ts';
import { indexPatch } from './pages.ts';
import type { PatchIndex } from './pages.ts';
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

const snapshot = (...patches: string[]) => {
  const index: PatchIndex = { files: [], slices: [] };
  let end = 0;

  for (const patch of patches) {
    const parser = indexPatch(['M', 'file'], index.files, index.slices, end);

    parser.push(Buffer.from(patch));
    end = parser.finish();
  }

  const data = Buffer.from(patches.join(''));
  const read = (into: Uint8Array, offset: number) => Effect.sync(() => data.copy(into, 0, offset));

  return { index, read };
};

const search = (
  query: string,
  { patches = [changed, added], files = [0, 1], limit = 1000, current = true } = {},
) => {
  const { index, read } = snapshot(...patches);

  return searchDiff(index, read, {
    pattern: textPattern(query),
    files,
    limit,
    isCurrent: () => current,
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
        rows: [1, 1],
        count: 1,
        excerpt: ['const ', 'retry', ' = 5;'],
      },
      {
        file: 0,
        kind: 'removed',
        line: 3,
        rows: [2, 2],
        count: 1,
        excerpt: ['…st old = ', 'retry', ';'],
      },
      {
        file: 0,
        kind: 'unchanged',
        line: 40,
        rows: [4, 6],
        count: 1,
        excerpt: ['end(', 'retry', ');'],
      },
      {
        file: 0,
        kind: 'added',
        line: 41,
        rows: [5, 7],
        count: 1,
        excerpt: ['finish(', 'Retry', ');'],
      },
    ]);
  }),
);

it.effect('gives a line the same row as the stop of its change', () =>
  Effect.gen(function* () {
    const { index } = snapshot(changed);
    const { lines } = yield* search('const retry', { files: [0] });
    const last = yield* search('finish', { files: [0] });
    const found = [...lines, ...last.lines];
    const rows = found.map((line) => line.rows[0]);
    const inOne = found.map((line) => line.rows[1]);

    expect(rows).toEqual(index.files[0]?.stops?.map(([row]) => row));
    expect(inOne).toEqual(index.files[0]?.unified?.stops?.map(([row]) => row));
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
    expect(found.more).toBe(more);
  }),
);

it.effect('finds text on both sides of a chunk without losing characters', () =>
  Effect.gen(function* () {
    const wide = 'åäöéü🚀'.repeat(8000);
    const patch = `diff --git a/w b/w\n@@ -0,0 +1,3 @@\n+${wide}needle${wide}\n+x\n+needle\n`;
    const { lines } = yield* search('needle', { patches: [patch], files: [0] });

    expect(lines.map(({ line, rows }) => [line, rows[0]])).toEqual([
      [1, 0],
      [3, 2],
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
