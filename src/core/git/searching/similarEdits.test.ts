import { Buffer } from 'node:buffer';

import { it } from '@effect/vitest';
import { Effect, Exit } from 'effect';
import { expect } from 'vitest';

import type { Lines } from '../../lineRanges.ts';
import { indexPatch } from '../pages/pages.ts';
import type { PatchIndex } from '../pages/pages.ts';
import type { Readable } from '../pages/snapshot.ts';
import { similarEdits } from './similarEdits.ts';

const patchOf = (name: string, ...lines: string[]) =>
  [`diff --git a/${name} b/${name}`, `--- a/${name}`, `+++ b/${name}`, ...lines, ''].join('\n');

const first = patchOf(
  'a.ts',
  '@@ -1,4 +1,5 @@',
  ' start();',
  '-load(5);',
  '-stop();',
  '+load(limit);',
  '+stop(now);',
  '+end();',
  ' done();',
);

const second = patchOf(
  'b.ts',
  '@@ -10,3 +20,3 @@',
  ' start();',
  '-  wait(5);',
  '+  wait(limit);',
  ' done();',
  '@@ -40 +50 @@',
  '-rest(5);',
  '+rest(9);',
);

const compare = (
  patches: readonly string[],
  lines: Lines,
  { limit = 10, isCurrent = () => true }: { limit?: number; isCurrent?: () => boolean } = {},
) => {
  const index: PatchIndex = { files: [], slices: [] };
  let end = 0;

  for (const patch of patches) {
    const parser = indexPatch(['M', 'file'], index.files, index.slices, end);

    parser.push(Buffer.from(patch));
    end = parser.finish();
  }

  const data = Buffer.from(patches.join(''));

  const file: Readable = {
    read: (into, { position = 0 } = {}) => Effect.sync(() => data.copy(into, 0, Number(position))),
  };

  return similarEdits(
    { ...index, fileOf: () => file },
    {
      file: 0,
      lines,
      files: patches.map((_, place) => place),
      limit,
      isCurrent,
      drawn: (place) => index.files[place],
    },
  );
};

it.effect('finds the same edit, and other edits of the same code', () =>
  Effect.gen(function* () {
    expect(yield* compare([first, second], { old: [[2, 2]], new: [] })).toEqual({
      swap: { from: '5', to: 'limit' },
      same: [{ file: 1, line: 21, excerpt: ['wait(', 'limit', ');'] }],
      other: [{ file: 1, line: 50, excerpt: ['rest(', '9', ');'] }],
      more: false,
    });
  }),
);

it.effect('takes the edit that was made elsewhere from several lines', () =>
  Effect.gen(function* () {
    const stops = patchOf('c.ts', '@@ -1 +1 @@', '-stop();', '+halt();');
    const both = { old: [], new: [[2, 3]] } as const;
    const swapped = patchOf('d.ts', '@@ -1 +1 @@', '-halt(1);', '+rest(1);');

    expect((yield* compare([stops, swapped], { old: [[1, 1]], new: [] })).swap).toEqual({
      from: 'stop',
      to: 'halt',
    });

    expect(yield* compare([first, second], both)).toMatchObject({ swap: { from: '5' } });
  }),
);

it.effect('finds the same words also where the quotes around them stayed', () =>
  Effect.gen(function* () {
    const named = patchOf('c.ts', '@@ -1 +1 @@', "-wait('5 s');", '+wait(limit);');
    const longer = patchOf('d.ts', '@@ -1 +1 @@', "-rest('5 s');", "+rest('1 min');");

    expect(yield* compare([named, longer], { old: [[1, 1]], new: [] })).toMatchObject({
      same: [],
      other: [{ file: 1, excerpt: ["rest('", '1 min', "');"] }],
    });
  }),
);

it.effect('says what it compared when nothing is alike', () =>
  Effect.gen(function* () {
    expect(yield* compare([first], { old: [[2, 2]], new: [] })).toEqual({
      swap: { from: '5', to: 'limit' },
      same: [],
      other: [],
      more: false,
    });
  }),
);

it.effect('compares nothing for lines that replaced no words', () =>
  Effect.gen(function* () {
    const none = { same: [], other: [], more: false };

    expect(yield* compare([first, second], { old: [], new: [[4, 4]] })).toEqual(none);
    expect(yield* compare([first, second], { old: [[1, 1]], new: [[1, 1]] })).toEqual(none);
  }),
);

it.effect('stops at the limit, the same edits first', () =>
  Effect.gen(function* () {
    const found = yield* compare([first, second], { old: [[2, 2]], new: [] }, { limit: 1 });

    expect(found).toMatchObject({ same: [{ line: 21 }], other: [], more: true });
  }),
);

it.effect('stops when a newer one started', () =>
  Effect.gen(function* () {
    const found = yield* Effect.exit(
      compare([first], { old: [[2, 2]], new: [] }, { isCurrent: () => false }),
    );

    expect(Exit.hasInterrupts(found)).toBe(true);
  }),
);
