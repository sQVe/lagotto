import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';

import { FileFilter } from './FileFilter.ts';

it.effect.each([
  [1, 'Search 1 file'],
  [56, 'Search 56 files'],
] as const)('with a total of %i, the empty search field shows the count', ([total, placeholder]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(FileFilter, { query: '', mode: 'name', kinds: [], total });

    scene
      .expect(HtmlLocator.role('searchbox', { name: 'Search file names' }))
      .toHaveAttribute('placeholder', placeholder);
  }),
);
