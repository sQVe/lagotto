import { layer } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { HtmlLocator, HtmlPlay, TestAnimationFrames } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { FileFilter } from './FileFilter.ts';

const field = (name: string) => HtmlLocator.role('textbox', { name });

layer(Layer.merge(TestHost.layer(), TestAnimationFrames.layer), { buildPerTest: true })(
  'the filter menu',
  (it) => {
    const props = {
      kinds: [{ name: 'Tests', count: 3, picked: true }],
      hideViewed: false,
      viewed: 4,
      only: '',
      hide: '*.snap',
      query: '',
      mode: 'name' as const,
      total: 9,
      hidden: 6,
      hiddenBy: { lagottoFile: 0, everywhere: 0 },
    };

    it.effect('says what is hidden, and takes more to filter by while it stays open', () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(FileFilter, props);

        yield* play.click(
          HtmlLocator.role('button', { name: 'Filter files, 6 of 9 files hidden' }),
        );

        yield* play.expect(HtmlLocator.role('checkbox', { name: /^Tests/u })).toBeChecked();
        yield* play.expect(field('Hide')).toHaveValue('*.snap');
        yield* play.click(HtmlLocator.role('checkbox', { name: /^Tests/u }));
        yield* play.click(HtmlLocator.role('checkbox', { name: /^Hide viewed files/u }));
        yield* play.type(field('Only'), 'src/');
        yield* play.type(field('Hide'), 'docs/');

        expect(play.root.emitted).toEqual([
          { _tag: 'PickedKind', kind: 'Tests' },
          { _tag: 'PickedHideViewed', on: true },
          { _tag: 'TypedOnly', patterns: 'src/' },
          { _tag: 'TypedHide', patterns: 'docs/' },
        ]);
      }),
    );

    it.effect('names what the places in Settings hide, and goes there', () =>
      Effect.gen(function* () {
        const hiddenBy = { lagottoFile: 2, everywhere: 1 };
        const play = yield* HtmlPlay.make(FileFilter, { ...props, hiddenBy });

        const name = 'Filter files, 6 of 9 files hidden, 2 by lagotto.json, 1 in all repositories';

        yield* play.click(HtmlLocator.role('button', { name }));
        yield* play.click(HtmlLocator.role('button', { name: 'Open Settings' }));
        yield* TestAnimationFrames.fire();
        yield* TestAnimationFrames.fire();
        yield* TestHost.settle;
        expect(play.root.emitted).toEqual([{ _tag: 'PickedSettings' }]);
      }),
    );
  },
);
