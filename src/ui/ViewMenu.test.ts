import { layer } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { HtmlLocator, HtmlPlay, TestAnimationFrames } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { ViewMenu } from './ViewMenu.ts';

const folds = { open: true, closed: true };
const option = (name: RegExp) => HtmlLocator.role('menuitemradio', { name });

layer(Layer.merge(TestHost.layer(), TestAnimationFrames.layer), { buildPerTest: true })(
  'ViewMenu',
  (it) => {
    it.effect.each([
      ['Automatic', 'automatic'],
      ['Side by side', 'split'],
      ['Unified', 'unified'],
    ] as const)('picks %s', ([name, layout]) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ViewMenu, {
          layout: 'split',
          drawn: 'split',
          wrap: true,
          folds,
        });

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
          folds,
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
        const play = yield* HtmlPlay.make(ViewMenu, {
          layout: 'split',
          drawn: 'split',
          wrap,
          folds,
        });

        const wraps = HtmlLocator.role('menuitemcheckbox', { name: 'Wrap long lines' });

        yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
        yield* play.expect(wraps).toHaveAttribute('aria-checked', String(wrap));
        yield* play.click(wraps);
        expect(play.root.emitted).toEqual([{ _tag: 'PickedWrap', wrap: !wrap }]);
      }),
    );

    it.effect.each([
      ['Collapse all files', true],
      ['Expand all files', false],
    ] as const)('offers to %s, unless it would do nothing', ([name, closed]) =>
      Effect.gen(function* () {
        const props = { layout: 'split', drawn: 'split', wrap: true } as const;
        const view = HtmlLocator.role('button', { name: 'View, Side by side' });
        const action = HtmlLocator.role('menuitem', { name });
        const play = yield* HtmlPlay.make(ViewMenu, { ...props, folds });

        yield* play.click(view);
        yield* play.click(action);
        expect(play.root.emitted).toEqual([{ _tag: 'FoldedFiles', closed }]);
        yield* play.expect(action).toBeAbsent();

        const idle = yield* HtmlPlay.make(ViewMenu, {
          ...props,
          folds: { open: !closed, closed },
        });

        yield* idle.click(view);
        yield* idle.expect(action).toHaveAttribute('aria-disabled', 'true');
      }),
    );

    it.effect('opens Settings once the closed menu has given the focus back', () =>
      Effect.gen(function* () {
        const props = { layout: 'split', drawn: 'split', wrap: true, folds } as const;
        const play = yield* HtmlPlay.make(ViewMenu, props);

        yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
        yield* play.click(HtmlLocator.role('menuitem', { name: 'Settings…' }));
        yield* TestAnimationFrames.fire();
        yield* TestAnimationFrames.fire();
        yield* TestHost.settle;
        expect(play.root.emitted).toEqual([{ _tag: 'PickedSettings' }]);
      }),
    );
  },
);
