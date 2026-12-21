import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { HtmlScene, HtmlLocator } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { TrackList, ReadReview, ReviewMessage, ReviewViewNoDeps } from './ReviewView.ts';

const review = {
  branch: 'topic',
  base: 'main',
  files: [
    { path: 'one.ts', status: 'M', first: 0, pages: [1] },
    { path: 'two.ts', status: 'A', first: 1, pages: [1] },
  ],
};

const loaded = ReviewMessage.LoadedReview({ review });

it.effect('selects the first change and follows file selection', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.expectExact(ReadReview).resolve(ReadReview, loaded);
    expect(story.model).toMatchObject({ selected: 0 });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 1 });
  }),
);

it.effect('opens another file from the list', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene
      .resolve(ReadReview, loaded)
      .expectMount(TrackList({ selected: 0 }))
      .click('two.ts')
      .expectMount(TrackList({ selected: 1 }))
      .expect(HtmlLocator.role('heading', { name: 'two.tsAdded' }))
      .toExist();
  }),
);

it.effect('shows the host failure', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene
      .resolve(ReadReview, ReviewMessage.FailedReview({ message: 'No base' }))
      .expect(HtmlLocator.role('alert'))
      .toHaveText('No base');
  }),
);

it.effect.prop(
  'the last file selected wins regardless of earlier clicks',
  [Schema.Array(Schema.Literals([0, 1]))],
  ([indices]) =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});
      story.resolve(ReadReview, loaded);

      for (const index of indices) {
        story.send(ReviewMessage.ClickedFile({ index }));
      }

      expect(story.model).toMatchObject({ selected: indices.at(-1) ?? 0 });
    }),
);

it.effect('a successful review replaces an earlier failure', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.FailedReview({ message: 'Offline' })).send(loaded);

    expect(story.model).toEqual({
      state: 'ready',
      review,
      selected: 0,
      jump: 0,
      sequence: 0,
      start: 0,
    });
  }),
);
