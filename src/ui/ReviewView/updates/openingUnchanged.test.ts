import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../tests/reviewStories.ts';
import { EnterBeside, EnterDrawn, FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { FindUnchanged, OpenUnchanged, ReadReview } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const moved = ReviewMessage.MovedFocus();
const path = 'lib/other.ts';

const file = {
  path,
  status: '=',
  group: 'code' as const,
  first: 9,
  pages: [4],
  additions: 0,
  deletions: 0,
};

const opened = ReviewMessage.OpenedUnchanged({ version: 0, path, file });

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded),
);

it.effect('typing a file name also finds files that the review leaves alone', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story
      .send(ReviewMessage.TypedFile({ query: 'oth' }))
      .resolve(FindUnchanged, ReviewMessage.FoundUnchanged({ version: 0, paths: [path] }));

    expect(story.model).toMatchObject({ foundUnchanged: [path], beside: { open: false } });

    // It can be a changed file in this version.
    story.send(ReviewMessage.FoundUnchanged({ version: 4, paths: ['late.ts'] }));
    expect(story.model).toMatchObject({ foundUnchanged: [path] });
  }),
);

it.effect('opens one beside the diff, which stays where it is, and reads it once', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PickedUnchanged({ path }));
    story.resolve(EnterBeside, moved).resolve(OpenUnchanged, opened).resolve(EnterDrawn, moved);

    expect(story.model).toMatchObject({
      selected: 0,
      sequence: 0,
      beside: { open: true, place: { kind: 'unchanged', path } },
      unchanged: [{ path, file: { unchanged: true, first: 9 } }],
    });

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ReturnedBeside()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { place: { kind: 'unchanged', path } } });

    // Enter in it has no place in the diff to go to.
    story.send(ReviewMessage.PressedShowInDiff());
    expect(story.model).toMatchObject({ selected: 0, sequence: 0 });
  }),
);

it.effect('says why one cannot be shown, and leaves out an answer about another version', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const problem = 'This file is not text.';

    story.send(ReviewMessage.PickedUnchanged({ path })).resolve(EnterBeside, moved);
    story.resolve(OpenUnchanged, ReviewMessage.OpenedUnchanged({ version: 4, path, problem }));
    expect(story.model).toMatchObject({ unchanged: [] });

    story.send(ReviewMessage.OpenedUnchanged({ version: 0, path, problem }));
    story.resolve(EnterDrawn, moved);
    expect(story.model).toMatchObject({ unchanged: [{ path, problem }] });

    // The host can have been too slow, so showing it again tries again.
    story.send(ReviewMessage.PressedBeside()).resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);
    story.resolve(OpenUnchanged, opened).resolve(EnterDrawn, moved);
    expect(story.model).toMatchObject({ unchanged: [{ path, file: { first: 9 } }] });
  }),
);
