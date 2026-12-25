import { Buffer } from 'node:buffer';

import { it } from '@effect/vitest';
import { Effect, Exit } from 'effect';
import { expect } from 'vitest';

import { readWholeLines } from './diffText.ts';
import type { Readable } from './snapshot.ts';

const read = Effect.fnUntraced(function* (
  text: string,
  { wanted = Infinity, current = true }: { wanted?: number; current?: boolean } = {},
) {
  const before = Buffer.from('before\n');
  const wholeText = Buffer.from(text);
  const data = Buffer.concat([before, wholeText, Buffer.from('after\n')]);

  const file: Readable = {
    read: (into, { position = 0 } = {}) => Effect.sync(() => data.copy(into, 0, Number(position))),
  };

  const range = { start: before.length, end: before.length + wholeText.length };
  const taken: string[] = [];

  yield* readWholeLines(file, range, {
    isCurrent: () => current,
    take: (part) => taken.push(part) < wanted,
  });

  return taken;
});

const lines = 'å line of text\n'.repeat(10_000);

it.effect('text longer than one read comes in parts that end with a whole line', () =>
  Effect.gen(function* () {
    const taken = yield* read(lines);

    expect(taken.length).toBeGreaterThan(1);
    expect(taken.every((part) => part.endsWith('text\n'))).toBe(true);
    expect(taken.join('') === lines).toBe(true);
  }),
);

it.effect('a line longer than several reads stays whole', () =>
  Effect.gen(function* () {
    const long = 'å'.repeat(100_000) + '\n';
    const taken = yield* read('first\n' + long + 'last');

    expect(taken.map((part) => part.length)).toEqual([6, long.length + 4]);
    expect(taken.join('') === 'first\n' + long + 'last').toBe(true);
  }),
);

it.effect('reads no more than what is wanted', () =>
  Effect.gen(function* () {
    expect(yield* read(lines, { wanted: 1 })).toHaveLength(1);
  }),
);

it.effect('stops when the text is out of date', () =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(read(lines, { current: false }));

    expect(Exit.hasInterrupts(exit)).toBe(true);
  }),
);
