import { expect, it } from '@effect/vitest';
import { Effect } from 'effect';
import { TestHost } from 'effect/ui/testing';

import { groups } from './examples.ts';

const examples = groups.flatMap(({ components }) => components.flatMap((all) => all.examples));

const drawn = examples.flatMap(({ name, play }) => (play ? [[name, play] as const] : []));

it.effect.each(drawn)('draws %s', ([, play]) =>
  Effect.gen(function* () {
    const { children } = yield* play;

    expect(children).not.toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
);

it('gives every example a name of its own', () => {
  const names = examples.map(({ name }) => name);

  expect(names).not.toEqual([]);
  expect(new Set(names).size).toBe(names.length);
});
