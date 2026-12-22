import { layer } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { ViewMenu } from './ViewMenu.ts';

const option = (name: RegExp) => HtmlLocator.role('menuitemradio', { name });

layer(TestHost.layer(), { buildPerTest: true })('ViewMenu', (it) => {
  it.effect.each([
    ['Automatic', 'automatic'],
    ['Side by side', 'split'],
    ['Unified', 'unified'],
  ] as const)('picks %s', ([name, layout]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, { layout: 'split', drawn: 'split', wrap: true });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.click(option(new RegExp('^' + name, 'u')));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedLayout', layout }]);
    }),
  );

  it.effect('says which layout the width chose', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, {
        layout: 'automatic',
        drawn: 'unified',
        wrap: true,
      });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Automatic, now unified' }));
      yield* play.expect(option(/^Automatic/u)).toHaveText('Automaticnow unified');
      yield* play.expect(option(/^Automatic/u)).toBeChecked();
      yield* play.expect(option(/^Unified/u)).toBeChecked(false);
      yield* play.expect(HtmlLocator.role('group', { name: 'Layout' })).toExist();
    }),
  );

  it.effect.each([true, false])('changes whether long lines wrap from %s', (wrap) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, { layout: 'split', drawn: 'split', wrap });
      const wraps = HtmlLocator.role('menuitemcheckbox', { name: 'Wrap long lines' });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.expect(wraps).toHaveAttribute('aria-checked', String(wrap));
      yield* play.click(wraps);
      expect(play.root.emitted).toEqual([{ _tag: 'PickedWrap', wrap: !wrap }]);
    }),
  );
});
