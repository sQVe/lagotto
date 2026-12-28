import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { describe, expect } from 'vitest';

import { loaded } from '../../../../../tests/reviewStories.ts';
import { FadeSwitcher, FocusDiff } from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { FindBranches, ReadAgain, ReadReview } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';
import { CheckOut } from '../connectingT3/hostT3.ts';

const away = { repository: '/work/.git', branch: 'feat/away', remote: 'example.com/acme/shop' };

const listed = ReviewMessage.FoundBranches({ repository: '', found: { now: 0, branches: [] } });

describe('a branch that only another computer has', () => {
  const pickAway = Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story
      .resolve(ReadReview, loaded)
      .send(ReviewMessage.OpenedSwitcher())
      .resolve(FindBranches, listed)
      .send(ReviewMessage.PickedAway(away));

    return story;
  });

  it.effect('opens once it is here', () =>
    Effect.gen(function* () {
      const story = yield* pickAway;

      story
        .expectExact(CheckOut.make(away))
        .resolve(CheckOut, ReviewMessage.CheckedOut({ ...away, folder: '/work/feat-away' }))
        .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
        .resolve(FocusDiff, ReviewMessage.FocusedDiff())
        .expectExact(ReadAgain.make({ version: 1, folder: '/work/feat-away', leaves: true }))
        .resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 1, message: 'Gone' }));
    }),
  );

  it.effect('stays away when the reader went on meanwhile', () =>
    Effect.gen(function* () {
      const story = yield* pickAway;

      story
        .keepPending(CheckOut)
        .send(ReviewMessage.ClosedSwitcher())
        .keepPending(CheckOut)
        .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
        .resolve(CheckOut, ReviewMessage.CheckedOut({ ...away, folder: '/work/feat-away' }));

      expect(story.model).toMatchObject({ load: { step: 'none' } });
    }),
  );

  it.effect.each([
    ReviewMessage.CheckedOut({ ...away, folder: '/work/feat-away' }),
    ReviewMessage.FailedCheckOut({ ...away, problem: 'No.' }),
  ])('leaves a list alone that the reader opened again meanwhile, after %o', (answer) =>
    Effect.gen(function* () {
      const story = yield* pickAway;

      story
        .keepPending(CheckOut)
        .send(ReviewMessage.ClosedSwitcher())
        .keepPending(CheckOut)
        .resolve(FadeSwitcher, ReviewMessage.FadedSwitcher())
        .keepPending(CheckOut)
        .send(ReviewMessage.OpenedSwitcher())
        .keepPending(CheckOut)
        .resolve(FindBranches, listed)
        .resolve(CheckOut, answer);

      expect(story.model).toMatchObject({
        switcher: { open: true, checkingOut: undefined },
        load: { step: 'none' },
      });
    }),
  );

  it.effect('says why it cannot be here, until the reader types', () =>
    Effect.gen(function* () {
      const story = yield* pickAway;

      story
        .resolve(CheckOut, ReviewMessage.FailedCheckOut({ ...away, problem: 'No.' }))
        .send(ReviewMessage.TypedBranch({ query: 'other' }));

      expect(story.model).toMatchObject({ switcher: { checkingOut: undefined } });
    }),
  );

  it.effect('says why it cannot be here, until the list opens again', () =>
    Effect.gen(function* () {
      const story = yield* pickAway;
      const problem = 'feat/away is not pushed yet.';

      story.resolve(CheckOut, ReviewMessage.FailedCheckOut({ ...away, problem }));
      expect(story.model).toMatchObject({ switcher: { open: true, checkingOut: { problem } } });

      story.send(ReviewMessage.OpenedSwitcher()).resolve(FindBranches, listed);

      expect(story.model).toMatchObject({ switcher: { checkingOut: undefined } });
    }),
  );
});
