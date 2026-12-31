import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../../tests/reviewStories.ts';
import { EnterStart, FadeSwitcher, FocusDiff } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { FindProject, ReadAgain, ReadReview } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

const folder = '/work/shop';

const start = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  return story.resolve(ReadReview, loaded);
});

it.effect('opens the folder that the reader picks, or stays when they pick none', () =>
  Effect.gen(function* () {
    const story = yield* start;

    const pick = () =>
      story
        .send(ReviewMessage.RequestedProject())
        .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
        .expectExact(FindProject.make({}));

    const before = story.model;

    pick().resolve(FindProject, ReviewMessage.FoundProject({ folder: null }));
    expect(story.model).toEqual(before);

    pick()
      .resolve(FindProject, ReviewMessage.FoundProject({ folder }))
      .expectExact(
        FadeSwitcher.make({}),
        FocusDiff.make({}),
        ReadAgain.make({ version: 1, folder, leaves: true }),
      )
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff())
      .resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'Gone' }));
  }),
);

it.effect('opens a folder that came while the review loaded, the last one only', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story
      .keepPending(ReadReview)
      .send(ReviewMessage.DroppedProject({ folder: '/work/notes' }))
      .send(ReviewMessage.DroppedProject({ folder }))
      .resolve(ReadReview, loaded)
      .expectExact(FindProject.make({ dropped: folder }))
      .resolve(FindProject, ReviewMessage.FailedProject({ message: 'Gone' }));

    expect(story.model).toMatchObject({ state: 'ready', loadProblem: 'Gone' });
  }),
);

it.effect('opens a folder that came while there was nothing to go back to', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story
      .keepPending(ReadReview)
      .send(ReviewMessage.DroppedProject({ folder }))
      .resolve(ReadReview, ReviewMessage.FoundNothing({ reviews: [], now: 0 }))
      .resolve(EnterStart, ReviewMessage.MovedFocus())
      .resolve(FindProject, ReviewMessage.FoundProject({ folder }))
      .expectExact(ReadReview.make({ folder }))
      .resolve(ReadReview, loaded);

    expect(story.model).toMatchObject({ state: 'ready' });
  }),
);

it.effect('says why a dropped folder does not open, and keeps the review', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const message = 'Could not open shop. This path is not a Git repository.';

    story
      .send(ReviewMessage.DroppedProject({ folder }))
      .expectExact(FindProject.make({ dropped: folder }))
      .resolve(FindProject, ReviewMessage.FailedProject({ message }));

    expect(story.model).toMatchObject({ state: 'ready', loadProblem: message, version: 0 });

    // The next folder is that of the review on screen, so nothing loads.
    story
      .send(ReviewMessage.DroppedProject({ folder: loaded.review.folder }))
      .resolve(FindProject, ReviewMessage.FoundProject({ folder: loaded.review.folder }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher());

    expect(story.model).toMatchObject({ loadProblem: undefined, version: 0 });
  }),
);
