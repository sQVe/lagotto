import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect } from 'vitest';

import { codeLinks } from './codeLinks.ts';

const source = `import { a } from './a';

/** Sums. */
export const sum = (list: number[]) => {
  const each = list.map((one) => {
    return one + 1;
  });

  /** Adds. */
  function add() {
    return each;
  }

  return add();
};

class Cart {
  constructor() {
    fill();
  }

  total() {
    return 1;
  }
}

export const load = Effect.fn('load')(function* () {
  const read = Effect.fnUntraced(function* () {
    yield* step;
  });

  yield* read();
});

const table = {
  open: () => {
    show();
  },
  close: make(function inner() {
    hide();
  }),
  turn: make(() => {
    show();
  }),
};
`;

const cases: readonly (readonly [first: number, last: number, name: string | undefined])[] = [
  [1, 1, undefined],
  [3, 15, 'sum'],
  [4, 4, 'sum'],
  [6, 6, 'sum'],
  [10, 10, 'add'],
  [9, 12, 'add'],
  [11, 12, 'add'],
  [11, 14, 'sum'],
  [13, 13, undefined],
  [19, 19, 'Cart'],
  [23, 23, 'total'],
  [19, 23, undefined],
  [27, 27, 'load'],
  [29, 29, 'read'],
  [32, 32, 'load'],
  [37, 37, 'open'],
  [40, 40, 'inner'],
  [43, 43, 'table'],
  [15, 27, undefined],
];

it.effect('finds the innermost function with a name that has all of the lines', () =>
  Effect.gen(function* () {
    const { around } = yield* codeLinks({
      has: () => true,
      read: () => Effect.succeed(source),
      prepare: () => Effect.void,
      containing: () => Effect.succeed([]),
      countOthers: () => Effect.succeed(0),
    });

    const nameOf = Effect.fnUntraced(function* (first: number, last: number) {
      const at = yield* around('cart.ts', first, last);

      return at && source.split('\n')[at.line - 1]?.slice(at.start, at.end);
    });

    for (const [first, last, name] of cases) {
      expect([first, last, yield* nameOf(first, last)]).toEqual([first, last, name]);
    }
  }),
);
