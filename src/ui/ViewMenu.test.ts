import { layer } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlPlay, HtmlScene } from 'effect/ui/html/testing';
import { Menu } from 'effect/ui/kit';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { PressAgain } from '../kit/keyboard/pressAgain.ts';
import { commands, hotkey } from './commands.ts';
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

const [{ ctrl = false, meta = false } = {}] = hotkey(commands.menu, undefined);
const passedOn = [commands.menu.key, commands.files.key, commands.search.key];

layer(TestHost.layer(), { buildPerTest: true })('ViewMenu', (it) => {
  it.effect.each([
    ['Automatic', 'automatic'],
    ['Side by side', 'split'],
    ['Connected', 'connected'],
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

      const groupText = (name: string) => play.expect(HtmlLocator.role('group', { name }));

      yield* groupText('Display').toHaveText(
        'One file at a timeWrap long linesHide whitespace changes',
      );

      yield* groupText('Files').toHaveText('Group by kindCollapse allExpand all');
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

  it.effect.each(passedOn)('closes for Ctrl+%s', (key) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ViewMenu, { ...split, wrap: true });

      yield* play.click(HtmlLocator.role('button', { name: 'View, Side by side' }));
      yield* play.press(key, { ctrl, meta });
      yield* play.expect(option(/^Unified/u)).toBeAbsent();
    }),
  );

  it.effect.each(passedOn)('passes Ctrl+%s on once it is gone', (key) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ViewMenu, { ...split, wrap: true });

      scene
        .childEmit(Menu, { _tag: 'RequestedOpen', triggerId: null, reason: 'trigger-press' })
        .fireDocument('keydown', { key, ctrl, meta, modal: true })
        .childEmit(Menu, { _tag: 'Settled', open: false })
        .resolve(PressAgain.make({ key }), undefined)
        .childEmit(Menu, { _tag: 'Settled', open: false });
    }),
  );
});
