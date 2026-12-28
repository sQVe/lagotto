import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../tests/reviewStories.ts';
import type { Review } from '../../../core/review.ts';
import { FadeSwitcher, FocusDiff, KeepFocus } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadAgain, ReadReview, SaveChoices, SaveMarks, UseVersion } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const { review, marks } = loaded;
const { folder, repository, base } = review;
const used = ReviewMessage.UsedVersion();
const marked = [{ index: 0, viewed: true }];

const start = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, loaded);

  /** Names a default branch in Settings, and leaves Settings open. */
  const name = (wanted: string) => {
    const changes = { compareWith: { [repository]: wanted } };

    story.send(ReviewMessage.OpenedSettings({ page: 'projects' }));
    story.send(ReviewMessage.PickedChoices({ changes }));

    return story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes }));
  };

  return { story, name };
});

const against = (version: number, more: Partial<typeof Review.Type>) =>
  ReviewMessage.LoadedAgain({
    version,
    review: { ...review, id: 'load ' + version, ...more },
    marks,
    comments: { shown: [] },
  });

it.effect('starts a load over when Settings closes with another default branch', () =>
  Effect.gen(function* () {
    const { story, name } = yield* start;

    story.send(ReviewMessage.RequestedLoad());
    story.expectExact(ReadAgain.make({ version: 1, folder }));
    story.keepPending(ReadAgain);

    name('dev').keepPending(ReadAgain);
    story.send(ReviewMessage.ClosedSettings());
    story.expectExact(ReadAgain.make({ version: 2, folder }));
    story.resolve(ReadAgain, against(2, { base: 'dev' })).resolve(UseVersion, used);
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ review: { base: 'dev' }, load: { step: 'none' } });
  }),
);

it.effect('stays on this branch after another one was refused, and saves before it loads', () =>
  Effect.gen(function* () {
    const { story, name } = yield* start;

    story.send(ReviewMessage.ToggledViewed({ index: 0 })).keepPending(SaveMarks);

    story
      .send(ReviewMessage.PickedBranch({ folder: '/work/other' }))
      .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
      .resolve(FocusDiff, ReviewMessage.FocusedDiff());

    story.resolve(SaveMarks, ReviewMessage.FailedMarks({ marks: marked, message: 'Disk full' }));
    expect(story.model).toMatchObject({ load: { step: 'none', folder: '/work/other' } });

    name('dev').send(ReviewMessage.ClosedSettings());
    story.expectExact(SaveMarks.make({ marks: marked }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: marked }));

    story.expectExact(
      ReadAgain.make({ version: 1, folder, previous: { id: review.id, files: [0] } }),
    );

    story.resolve(ReadAgain, against(1, { base: 'dev' })).resolve(UseVersion, used);
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
  }),
);

it.effect('loads nothing when Settings closes with the default branch that it opened with', () =>
  Effect.gen(function* () {
    const { story, name } = yield* start;

    name('dev');
    name('').send(ReviewMessage.ClosedSettings()).expectNone();

    // Another window can change the choice, which this review then does not follow.
    name('dev').send(ReviewMessage.ClosedSettings());
    story.resolve(ReadAgain, against(1, { base })).resolve(UseVersion, used);
    story.send(ReviewMessage.OpenedSettings({}));
    story.send(ReviewMessage.ClosedSettings()).expectNone();
  }),
);

it.effect('says both that the default branch is not there and that the parent was left', () =>
  Effect.gen(function* () {
    const { story } = yield* start;
    const namedDefault = { name: 'dev', isFound: false };
    const leftBase = { name: 'feat/parent', isMerged: true };

    story.send(ReviewMessage.RequestedLoad());
    story.resolve(ReadAgain, against(1, { namedDefault, leftBase })).resolve(UseVersion, used);

    expect(story.model).toMatchObject({
      baseNotice:
        'No branch is named dev, so ' +
        base +
        ' counts as the default. feat/parent is in ' +
        base +
        ' now, so this compares with ' +
        base +
        '.',
    });
  }),
);

it.effect('says why a branch that is not merged gives nothing to compare with', () =>
  Effect.gen(function* () {
    const { story } = yield* start;
    const leftBase = { name: 'side', isMerged: false };

    story.send(ReviewMessage.RequestedLoad());

    story
      .resolve(ReadAgain, against(1, { base: 'dev', defaultBase: 'dev', leftBase }))
      .resolve(UseVersion, used)
      .resolve(KeepFocus, ReviewMessage.MovedFocus());

    expect(story.model).toMatchObject({
      baseNotice: 'All that this branch shares with side is in dev too, so this compares with dev.',
    });
  }),
);
