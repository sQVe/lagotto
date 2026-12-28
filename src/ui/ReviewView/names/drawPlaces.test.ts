import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { Html } from 'effect/ui/html';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';
import { expect } from 'vitest';

import { ColorCode } from '../../DiffView/codeColors.ts';
import { ReviewMessage } from '../definition.ts';
import { drawPlaces } from './drawPlaces.ts';

const excerpt = ['', 'run', '();'] as const;

const listOf = (path: string) =>
  Html.component({
    name: 'List',
    model: Schema.Struct({}),
    message: ReviewMessage,
  }).make({
    init: () => ({}),
    update: ({ model }) => model,
    view: (h) =>
      h.div.children(
        drawPlaces(h, {
          rows: [{ row: 0, path, line: 8, excerpt }],
          at: undefined,
          clicked: (row) => ReviewMessage.ClickedNamedPlace({ row }),
        }),
      ),
  });

it.effect('a file whose name has line breaks takes one line above its places', () =>
  Effect.gen(function* () {
    const path = 'odd\nfolder/two\nlines.ts';
    const scene = yield* HtmlScene.make(listOf(path), {});
    scene.expectMount(ColorCode({ path, excerpt, from: 0 }));

    const textIn = (name: string) => Locator.textOf(scene.get(Locator.className(name)));

    expect(textIn('matchName')).toBe('two lines.ts');
    expect(textIn('matchFolder')).toBe('odd folder');
  }),
);

it.effect('a file name with hidden characters shows a sign for each above its places', () =>
  Effect.gen(function* () {
    const path = 's\u200Bub/photo\u202Egnp.ts';
    const scene = yield* HtmlScene.make(listOf(path), {});
    scene.expectMount(ColorCode({ path, excerpt, from: 0 }));

    const textIn = (name: string) => Locator.textOf(scene.get(Locator.className(name)));

    expect(textIn('matchName')).toBe('photo\uFFFDgnp.ts');
    expect(textIn('matchFolder')).toBe('s\uFFFDub');
  }),
);
