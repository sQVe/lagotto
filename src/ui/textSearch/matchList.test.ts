import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';
import { expect } from 'vitest';

import { foundLine } from '../../../tests/reviewStories.ts';
import { matchList } from './matchList.ts';

const Message = UiSchema.TaggedEnum({ ClickedMatch: {} });

const matchesIn = (path: string) =>
  Html.component({
    name: 'Matches',
    model: Schema.Struct({}),
    message: Message,
  }).make({
    init: () => ({}),
    update: ({ model }) => model,
    view: (h) =>
      matchList(h, {
        files: [{ path }],
        lines: [foundLine(0, 3)],
        at: 0,
        open: [],
        turned: () => Message.ClickedMatch(),
        picked: () => Message.ClickedMatch(),
      }),
  });

it.effect('a file whose name has line breaks takes one line among the matches', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(matchesIn('odd\nfolder/two\nlines.ts'), {});
    const textIn = (name: string) => Locator.textOf(scene.get(Locator.className(name)));

    expect(textIn('matchName')).toBe('two lines.ts');
    expect(textIn('matchFolder')).toBe('odd folder');
  }),
);

it.effect('a file name with hidden characters shows a sign for each among the matches', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(matchesIn('s\u200Bub/photo\u202Egnp.ts'), {});
    const textIn = (name: string) => Locator.textOf(scene.get(Locator.className(name)));

    expect(textIn('matchName')).toBe('photo\uFFFDgnp.ts');
    expect(textIn('matchFolder')).toBe('s\uFFFDub');
  }),
);
