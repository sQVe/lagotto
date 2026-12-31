import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect } from 'vitest';

import { boundariesIn } from './boundaries.ts';

it.effect('reads named scopes without attaching a trailing or detached comment', () =>
  Effect.gen(function* () {
    const source = [
      'const first = 1; // unrelated',
      '// Reviews',
      'export class Reviews { // class note',
      '  read() {',
      '    return 1;',
      '  }',
      '}',
      '// unrelated',
      '',
      'type Names = {',
      '  name: string;',
      '};',
      "it('reads names', () => {",
      '  read();',
      '});',
    ].join('\n');

    expect(yield* boundariesIn('reviews.ts', source)).toEqual([
      { name: 'Reviews', start: 2, first: 3, last: 7 },
      { name: 'read', start: 4, first: 4, last: 6 },
      { name: 'Names', start: 10, first: 10, last: 12 },
      { name: 'reads names', start: 13, first: 13, last: 15 },
    ]);
  }),
);

it.effect('never guesses boundaries for a broken file or a language without rules', () =>
  Effect.gen(function* () {
    const source = 'function read() {\n  return 1;\n}';

    expect(yield* boundariesIn('file.js', source + '\n{')).toBeUndefined();
    expect(yield* boundariesIn('file.txt', source)).toBeUndefined();
  }),
);

it.effect('includes a test comment and names the callback inside it', () =>
  Effect.gen(function* () {
    const source = [
      '// Read each name.',
      "it('names', () => {",
      '  each(function read() {',
      '    work();',
      '  });',
      '});',
    ].join('\n');

    expect(yield* boundariesIn('names.js', source)).toEqual([
      { name: 'names', start: 1, first: 2, last: 6 },
      { name: 'read', start: 3, first: 3, last: 5 },
    ]);
  }),
);

it.effect('describes only functions, each with the comment directly above it', () =>
  Effect.gen(function* () {
    const source = [
      '// Note: using names of the file.',
      '// eslint-disable-next-line complexity',
      'export const read = () => {',
      '  /** Writes one. */',
      '  function write() {',
      '  }',
      '};',
      '// Not about it.',
      '',
      'function plain() {',
      '}',
      '/** Holds names. */',
      'class Names {',
      '  // Adds a name.',
      '  add() {',
      '  }',
      '}',
      '// Holds one.',
      'type Name = {',
      '};',
      '// Reads one.',
      'type Read = (',
      '  name: string,',
      ') => void;',
      '// Checks it.',
      "it('reads', () => {",
      '});',
    ].join('\n');

    const scopes = (yield* boundariesIn('names.ts', source)) ?? [];

    expect(scopes.map(({ name, about }) => [name, about?.sentence])).toEqual([
      ['read', 'Note: using names of the file.'],
      ['write', 'Writes one.'],
      ['plain', undefined],
      ['Names', undefined],
      ['add', 'Adds a name.'],
      ['Name', undefined],
      ['Read', undefined],
      ['reads', undefined],
    ]);
  }),
);
