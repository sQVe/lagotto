import { layer } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlPlay, HtmlScene } from 'effect/ui/html/testing';
import { Popover } from 'effect/ui/kit';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { PressAgain } from '../kit/keyboard/pressAgain.ts';
import { commands, hotkey } from './commands.ts';
import { FileFilter } from './FileFilter.ts';

const field = (name: string) => HtmlLocator.role('textbox', { name });

const [{ ctrl = false, meta = false } = {}] = hotkey(commands.menu, undefined);
const passedOn = [commands.menu.key, commands.files.key, commands.search.key];

layer(TestHost.layer(), { buildPerTest: true })('the filter menu', (it) => {
  const props = {
    kinds: [{ name: 'Tests', count: 3, picked: true }],
    only: '',
    hide: '*.snap',
    query: '',
    total: 9,
    hidden: 6,
    hiddenBy: { lagottoFile: 0, everywhere: 0 },
  };

  it.effect('says what is hidden, and takes more to filter by while it stays open', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FileFilter, props);

      yield* play.click(HtmlLocator.role('button', { name: 'Filter files, 6 of 9 files hidden' }));

      yield* play.expect(HtmlLocator.role('checkbox', { name: /^Tests/u })).toBeChecked();
      yield* play.expect(field('Hide')).toHaveValue('*.snap');
      yield* play.click(HtmlLocator.role('checkbox', { name: /^Tests/u }));
      yield* play.type(field('Only'), 'src/');
      yield* play.type(field('Hide'), 'docs/');

      expect(play.root.emitted).toEqual([
        { _tag: 'PickedKind', kind: 'Tests' },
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
      expect(play.root.emitted).toEqual([{ _tag: 'PickedSettings' }]);
    }),
  );

  it.effect.each(passedOn)('closes for Ctrl+%s', (key) =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(FileFilter, props);

      yield* play.click(HtmlLocator.role('button', { name: 'Filter files, 6 of 9 files hidden' }));
      yield* play.focus(field('Only'));
      yield* play.press(key, { ctrl, meta });
      yield* play.expect(field('Only')).toBeAbsent();
    }),
  );

  it.effect.each(passedOn)('passes Ctrl+%s on once it is gone', (key) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(FileFilter, props);

      scene
        .childEmit(Popover, { _tag: 'RequestedOpen', triggerId: null, reason: 'trigger-press' })
        .fireDocument('keydown', { key, ctrl, meta, modal: true })
        .childEmit(Popover, { _tag: 'Settled', open: false })
        .resolve(PressAgain.make({ key }), undefined)
        .childEmit(Popover, { _tag: 'Settled', open: false });
    }),
  );
});
