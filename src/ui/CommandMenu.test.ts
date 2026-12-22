import { layer } from '@effect/vitest';
import { Effect } from 'effect';
import { Component } from 'effect/ui';
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing';
import { TestHost } from 'effect/ui/testing';
import { expect } from 'vitest';

import { CommandMenuMessage, CommandMenuNoDeps, MarkdownPreference } from './CommandMenu.ts';

const props = {
  grouping: 'folder' as const,
  kinds: [
    { name: 'Code', count: 2, picked: true },
    { name: 'Docs', count: 1, picked: false },
  ],
  filtering: true,
};

const menuSaving = (saved: boolean) =>
  CommandMenuNoDeps.pipe(
    Component.provide(
      MarkdownPreference.toLayer(
        Effect.succeed(({ rendered }) => {
          if (rendered === undefined) {
            return Effect.succeed(CommandMenuMessage.LoadedDefault({ rendered: true }));
          }

          const result = saved
            ? CommandMenuMessage.SavedDefault({ rendered })
            : CommandMenuMessage.FailedSave();

          return Effect.succeed(result);
        }),
      ),
    ),
  );

const search = HtmlLocator.role('combobox', { name: 'Search commands' });
const options = HtmlLocator.role('option');
const option = (name: RegExp) => HtmlLocator.role('option', { name });
const shortcut = { ctrl: true };

layer(TestHost.layer())('CommandMenu', (it) => {
  it.effect('opens the saved Markdown default and reports a failed save', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(menuSaving(false), props);

      yield* play.press('k', shortcut);
      yield* play.expect(option(/^Open Markdown rendered.*Current/u)).toExist();
      yield* play.click(option(/^Open Markdown as source/u));
      yield* play.expect(HtmlLocator.role('alert')).toHaveText('Could not save your preference.');
      yield* play.press('k', shortcut);
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('closes after saving the Markdown default', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(menuSaving(true), props);

      yield* play.press('k', shortcut);
      yield* play.click(option(/^Open Markdown as source/u));
      yield* play.expect(search).toBeAbsent();
    }),
  );

  it.effect('finds a command by typing, runs it with Enter and starts empty next time', () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(menuSaving(true), props);

      yield* play.press('k', shortcut);
      yield* play.type(search, 'docs');
      yield* play.expect(options).toHaveCount(1);
      yield* play.keydown(search, 'Enter');
      expect(play.root.emitted).toEqual([{ _tag: 'PickedKind', kind: 'Docs' }]);
      yield* play.expect(search).toBeAbsent();

      yield* play.press('k', shortcut);
      yield* play.expect(options).toHaveCount(7);
      yield* play.click(option(/^Show all files/u));
      expect(play.root.emitted.at(-1)).toEqual({ _tag: 'PickedAll' });
    }),
  );
});
