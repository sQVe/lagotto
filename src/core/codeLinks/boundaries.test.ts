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
