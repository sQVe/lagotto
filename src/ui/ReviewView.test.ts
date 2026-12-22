import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { HtmlScene, HtmlLocator } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import type { Review } from '../core/review.ts';
import { FileTree } from '../kit/FileTree.ts';
import { ResizePanel } from '../kit/resizer.ts';
import { ReadReview, ReviewMessage, ReviewViewNoDeps } from './ReviewView.ts';

const review: typeof Review.Type = {
  branch: 'topic',
  base: 'main',
  files: [
    {
      path: 'one.ts',
      status: 'M',
      first: 0,
      pages: [1],
      group: 'code',
      additions: 1,
      deletions: 1,
    },
    {
      path: 'pnpm-lock.yaml',
      status: 'A',
      first: 1,
      pages: [1],
      group: 'generated',
      reason: 'lock file',
      additions: 1,
      deletions: 0,
    },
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
      .expectMount(ResizePanel())
      .childEmit(FileTree, { _tag: 'Selected', index: 1 })
      .expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yamlAdded' }))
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
      review: {
        ...review,
        files: [
          { ...review.files[0], group: 'Code', kind: 'change', label: 'Modified' },
          {
            ...review.files[1],
            group: 'Generated',
            kind: 'new',
            label: 'Added · Starts closed: lock file',
            closed: true,
          },
        ],
      },
      selected: 0,
      jump: 0,
      sequence: 0,
    });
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

    story.send(ReviewMessage.LoadedReview({ review: { ...review, files: [] } }));
    expect(files()).toEqual([]);
  }),
);
