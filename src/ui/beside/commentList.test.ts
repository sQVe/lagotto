import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator } from 'effect/ui/testing';
import { expect } from 'vitest';

import { commentList } from './commentList.ts';

const Message = UiSchema.TaggedEnum({ ClickedComment: {} });

const Comments = Html.component({
  name: 'Comments',
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: ({ model }) => model,
  view: (h) =>
    commentList(h, {
      comments: [{ kind: 'file', id: 'one', index: 0, text: 'Why?' }],
      files: [{ path: 'src/photo\u202Egnp.ts' }],
      absence: 'gone',
      chosen: undefined,
      picked: () => Message.ClickedComment(),
      opened: () => Message.ClickedComment(),
      removed: () => Message.ClickedComment(),
    }),
});

it.effect('a file name with hidden characters shows a sign for each above its comment', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(Comments, {});

    expect(Locator.textOf(scene.get(Locator.className('besideName')))).toBe('photo\uFFFDgnp.ts');
  }),
);
