import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded, marks, review } from '../../../../tests/reviewStories.ts';
import { FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadAgain, ReadReview, SavePlace, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const [, second] = review.files;
const files = second ? [{ path: second.path, status: second.status }] : [];

const place = {
  files,
  index: 0,
  isInside: true,
  past: 30,
  page: 0,
  lines: [],
  rows: [],
  below: [],
};

it.effect('opens a review at the file where the reader left it', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, place }));
    expect(story.model).toMatchObject({ selected: 1, target: 1, place });
  }),
);

it.effect('saves where the reader stops, and forgets it when newer changes load', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, place }));

    story
      .send(ReviewMessage.StoppedAt({ place }))
      .expectExact(SavePlace.make({ version: 0, place }))
      .resolve(SavePlace, ReviewMessage.SavedPlace());

    story
      .send(ReviewMessage.RequestedLoad())
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({ version: 1, review, marks, comments: { shown: [] }, place }),
      )
      .resolve(UseVersion, ReviewMessage.UsedVersion());

    // The diff on screen knows better where the reader is.
    expect(story.model).toMatchObject({ version: 1, place: undefined });
  }),
);

it.effect('opens another branch where the reader left that one', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const other = { ...review, id: 'other', branch: 'other' };

    story
      .resolve(ReadReview, loaded)
      .send(ReviewMessage.RequestedLoad())
      .resolve(
        ReadAgain,
        ReviewMessage.LoadedAgain({
          version: 1,
          review: other,
          marks,
          comments: { shown: [] },
          place,
        }),
      )
      .resolve(UseVersion, ReviewMessage.UsedVersion())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({ selected: 1, place });
  }),
);
