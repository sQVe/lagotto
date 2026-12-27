import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { choices, loaded, marks, mixed, review } from '../../../tests/reviewStories.ts';
import { RowKeys } from '../../kit/keyboard/rowKeys.ts';
import { EnterStart } from './browser.ts';
import { ReviewMessage } from './definition.ts';
import { ReadReview } from './host.ts';
import { ReviewViewNoDeps } from './ReviewView.ts';

it.effect('shows the host failure', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene
      .resolve(ReadReview, ReviewMessage.FoundNothing({ reviews: [], now: 0, problem: 'No base' }))
      .resolve(EnterStart, ReviewMessage.MovedFocus())
      .expectMount(RowKeys({ current: 0 }))
      .expect(HtmlLocator.role('alert'))
      .toHaveText('No base');
  }),
);

it.effect('keeps the same files mounted through navigation until a new review loads', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, loaded);

    const files = () => {
      const model = story.model;

      if (model.state !== 'ready') {
        throw new Error('Expected a loaded review');
      }

      return model.review.files;
    };

    const initial = files();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ViewedFile({ index: 0 }));
    expect(files()).toBe(initial);

    story.send(
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: { ...review, files: [] },
        marks,
        choices: choices('kind'),
      }),
    );

    expect(files()).toEqual([]);
  }),
);

it.effect('a review opened by folder starts at the first file in the tree', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks,
        choices: choices('folder'),
      }),
    );

    expect(story.model).toMatchObject({ order: [2, 1, 0], selected: 2 });
  }),
);
