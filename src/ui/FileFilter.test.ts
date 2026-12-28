import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';

import { FileFilter } from './FileFilter.ts';

const filter = {
  kinds: [],
  only: '',
  hide: '',
  hidden: 0,
  hiddenBy: { lagottoFile: 0, everywhere: 0 },
};

it.effect('the empty field says that it filters files', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(FileFilter, { ...filter, query: '', total: 2 });

    scene
      .expect(HtmlLocator.role('searchbox', { name: 'Search file names' }))
      .toHaveAttribute('placeholder', 'Filter files');
  }),
);

it.effect('the field shows its hotkey while it is empty', () =>
  Effect.gen(function* () {
    const shown = { ...filter, total: 2 };
    const empty = yield* HtmlScene.make(FileFilter, { ...shown, query: '' });
    const filled = yield* HtmlScene.make(FileFilter, { ...shown, query: 'src' });

    empty.expect(Locator.tag('kbd')).toHaveText('/');
    filled.expect(Locator.tag('kbd')).toHaveCount(0);
  }),
);

it.effect('the button in the field clears the search and keeps the focus there', () =>
  Effect.gen(function* () {
    const props = { ...filter, query: 'src', total: 2 };
    const scene = yield* HtmlScene.make(FileFilter, props);

    scene.click(HtmlLocator.role('button', { name: 'Clear search' }));
    scene.emitted({ _tag: 'TypedQuery', query: '' });
    scene.resolve(HtmlCommand.Focus, { found: true });

    const empty = yield* HtmlScene.make(FileFilter, { ...props, query: '' });

    empty.expect(HtmlLocator.role('button', { name: 'Clear search' })).toHaveCount(0);
  }),
);
