import { expect, it } from '@effect/vitest';
import { isEffectUiExample } from '@sqve/stomme-ui-library/effect-ui';
import { entries } from '@sqve/stomme-ui-library/entries';
import { Effect } from 'effect';
import { TestHost } from 'effect/ui/testing';

const drawn = entries.flatMap(({ example }) =>
  isEffectUiExample(example) ? [[example.name, example.play] as const] : [],
);

it.effect.each(drawn)('draws %s', ([, play]) =>
  Effect.gen(function* () {
    const { children } = (yield* play).container;

    expect(children).not.toEqual([]);
  }).pipe(Effect.scoped, Effect.provide(TestHost.layer())),
);

it('gives every example a name of its own', () => {
  const names = entries.map(({ example }) => example.name);

  expect(names).not.toEqual([]);
  expect(new Set(names).size).toBe(names.length);
});
