import { layer } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { ViewMenu } from './ViewMenu.ts';

const folds = { open: true, closed: true };

const split = {
  grouping: 'folder',
  layout: 'split',
  drawn: 'split',
  oneFile: false,
  hideWhitespace: true,
  folds,
} as const;

const option = (name: RegExp) => HtmlLocator.role('menuitemradio', { name });

layer(TestHost.layer(), { buildPerTest: true })('ViewMenu', (it) => {
  it.effect.each([
    ['Automatic', 'automatic'],
    ['Side by side', 'split'],
    ['Unified', 'unified'],
  ] as const)('picks %s', ([name, layout]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, {
        grouping: 'folder',
        layout: 'split',
        drawn: 'split',
        oneFile: false,
        wrap: true,
        hideWhitespace: true,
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
        grouping: 'folder',
        layout: 'automatic',
        drawn: 'unified',
        oneFile: false,
        wrap: true,
        hideWhitespace: true,
        folds,
      });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Automatic, now unified' }));
      yield* play.expect(option(/^Automatic/u)).toHaveText('Automaticnow unified');
      yield* play.expect(option(/^Automatic/u)).toBeChecked();
      yield* play.expect(option(/^Unified/u)).toBeChecked(false);
      yield* play.expect(HtmlLocator.role('group', { name: 'Layout' })).toExist();
      yield* play.expect(HtmlLocator.role('group', { name: 'Display' })).toExist();
    }),
  );

  it.effect.each([true, false])('changes whether each file shows alone from %s', (oneFile) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, { ...split, wrap: true, oneFile });
      const alone = HtmlLocator.role('menuitemcheckbox', { name: 'One file at a time' });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.expect(alone).toHaveAttribute('aria-checked', String(oneFile));
      yield* play.click(alone);
      expect(play.root.emitted).toEqual([{ _tag: 'PickedOneFile', on: !oneFile }]);
    }),
  );

  it.effect.each([true, false])('changes whether long lines wrap from %s', (wrap) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, { ...split, wrap });
      const wraps = HtmlLocator.role('menuitemcheckbox', { name: 'Wrap long lines' });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.expect(wraps).toHaveAttribute('aria-checked', String(wrap));
      yield* play.click(wraps);
      expect(play.root.emitted).toEqual([{ _tag: 'PickedWrap', wrap: !wrap }]);
    }),
  );

  it.effect.each([true, false])('changes whether whitespace changes hide from %s', (hides) =>
    Effect.gen(function* () {
      const props = { ...split, wrap: true, hideWhitespace: hides };
      const play = yield* HtmlPlay.make(ViewMenu, props);
      const hiding = HtmlLocator.role('menuitemcheckbox', { name: 'Hide whitespace changes' });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.expect(hiding).toHaveAttribute('aria-checked', String(hides));
      yield* play.click(hiding);
      expect(play.root.emitted).toEqual([{ _tag: 'PickedWhitespace', hide: !hides }]);
    }),
  );

  it.effect.each([
    ['folder', false, 'kind'],
    ['kind', true, 'folder'],
  ] as const)('changes the grouping from %s', ([grouping, checked, next]) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, { ...split, wrap: true, grouping });
      const byKind = HtmlLocator.role('menuitemcheckbox', { name: 'Group files by kind' });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.expect(byKind).toHaveAttribute('aria-checked', String(checked));
      yield* play.click(byKind);
      expect(play.root.emitted).toEqual([{ _tag: 'PickedGrouping', grouping: next }]);
    }),
  );

  it.effect.each([
    ['Collapse all files', true],
    ['Expand all files', false],
  ] as const)('offers to %s, unless it would do nothing', ([name, closed]) =>
    Effect.gen(function* () {
      const props = { ...split, wrap: true };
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

  it.effect('closes and asks for Settings', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, { ...split, wrap: true });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.click(HtmlLocator.role('menuitem', { name: 'Settings…' }));
      expect(play.root.emitted).toEqual([{ _tag: 'PickedSettings' }]);
    }),
  );
});
