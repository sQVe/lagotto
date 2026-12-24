import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';

import { FileFilter, TakeSelection } from './FileFilter.ts';

const filter = {
  kinds: [],
  hideViewed: false,
  viewed: 0,
  only: '',
  hide: '',
  hidden: 0,
  hiddenBy: { lagottoFile: 0, everywhere: 0 },
};

it.effect.each([
  [1, 'Search 1 file'],
  [56, 'Search 56 files'],
] as const)('with a total of %i, the empty search field shows the count', ([total, placeholder]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(FileFilter, { ...filter, query: '', mode: 'name', total });

    scene
      .expect(HtmlLocator.role('searchbox', { name: 'Search file names' }))
      .toHaveAttribute('placeholder', placeholder);
  }),
);

it.effect('the button in the field clears the search and keeps the focus there', () =>
  Effect.gen(function* () {
    const props = { ...filter, query: 'src', mode: 'name' as const, total: 2 };
    const scene = yield* HtmlScene.make(FileFilter, props);

    scene.click(HtmlLocator.role('button', { name: 'Clear search' }));
    scene.emitted({ _tag: 'TypedQuery', query: '' });
    scene.resolve(HtmlCommand.Focus, { found: true });

    const empty = yield* HtmlScene.make(FileFilter, { ...props, query: '' });

    empty.expect(HtmlLocator.role('button', { name: 'Clear search' })).toHaveCount(0);
  }),
);

it.effect('a press on what to search puts the focus in the field, so letters are not hotkeys', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(FileFilter, { ...filter, query: '', mode: 'name', total: 2 });

    story.send({ _tag: 'PressedMode' });
    story.resolve(HtmlCommand.Focus, { found: true });
  }),
);

it.effect('the hotkey takes what is selected in the diff, but only outside the field', () =>
  Effect.gen(function* () {
    const props = { ...filter, query: '', mode: 'text' as const, total: 2 };
    const story = yield* Story.make(FileFilter, props);

    story.send({ _tag: 'PressedSearch' });
    story.expectExact(TakeSelection);
    story.resolve(TakeSelection, { _tag: 'TookSelection', text: 'retry' });
    story.emitted({ _tag: 'PressedSearch', again: false, selected: 'retry' });
    story.resolve(HtmlCommand.Focus, { found: true });
    story.resolve(HtmlCommand.Select, { found: true });

    story.send({ _tag: 'EnteredField' }).send({ _tag: 'PressedSearch' });
    story.emitted({ _tag: 'PressedSearch', again: true });
    story.resolve(HtmlCommand.Select, { found: true });
  }),
);
