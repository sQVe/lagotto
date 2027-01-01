import { Effect } from 'effect';

import { ReviewError } from '../../core/review.ts';
import type { T3 } from '../../core/t3/t3.ts';

const withoutT3 = Effect.fail(new ReviewError({ message: 'Lagotto cannot reach T3 here.' }));

/** Answers what a page asks about T3. */
export const withT3 = (
  t3: T3 | undefined,
): {
  readonly findT3: () => T3['find'];
  readonly connectT3: (asked: { readonly code: string }) => ReturnType<T3['connect']>;
  readonly disconnectT3: () => T3['disconnect'];
} => ({
  findT3: () => t3?.find ?? Effect.succeed({ state: 'missing' }),
  connectT3: ({ code }) => t3?.connect(code) ?? withoutT3,
  disconnectT3: () => t3?.disconnect ?? withoutT3,
});
