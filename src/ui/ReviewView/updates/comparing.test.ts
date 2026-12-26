import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../tests/reviewStories.ts';
import { EnterBeside, FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { FindSimilar, ReadReview } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const moved = ReviewMessage.MovedFocus();
const compared = ReviewMessage.ComparedLines({ index: 0, lines: { old: [[1, 1]], new: [] } });

const similar = {
  swap: { from: '5', to: 'limit' },
  same: [{ file: 1, line: 21, excerpt: ['wait(', 'limit', ');'] as const }],
  other: [{ file: 0, line: 50, excerpt: ['rest(', '9', ');'] as const }],
  more: false,
};

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded).send(ReviewMessage.PressedSimilar()).send(compared),
);

const Asked = Schema.Struct({ by: Schema.String, since: Schema.Int });

const answer = (by: string, version = 0) =>
  ReviewMessage.FoundSimilar({ version, by, since: 0, similar });

it.effect('lists similar edits beside the diff, which moves only to a chosen one', () =>
  Effect.gen(function* () {
    const story = yield* start;

    expect(story.model).toMatchObject({ act: 'compare', beside: { open: false } });

    story.resolve(FindSimilar, answer('one')).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      selected: 0,
      sequence: 1,
      beside: { open: true, place: { kind: 'similar' } },
    });

    story.send(ReviewMessage.ClickedSimilar({ row: 0 }));

    expect(story.model).toMatchObject({
      selected: 1,
      act: 'leave',
      line: { side: 'right', line: 21 },
      similar: { at: 0 },
    });

    // The rows count on through both groups, and one step back undoes every jump of the list.
    story.send(ReviewMessage.ClickedSimilar({ row: 1 }));
    expect(story.model).toMatchObject({ selected: 0, act: 'line', line: { line: 50 } });
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ act: 'return', beside: { open: true, back: [] } });
  }),
);

it.effect('the same key closes the list, and only the list of similar edits', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.resolve(FindSimilar, answer('one')).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ClosedSimilar()).resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ beside: { open: false } });

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ClosedSimilar());
    expect(story.model).toMatchObject({ beside: { open: true, place: { kind: 'comments' } } });
  }),
);

it.effect('leaves out an answer about another version of the review', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.resolve(FindSimilar, answer('one', 7));
    expect(story.model).toMatchObject({ similar: undefined, beside: { open: false } });
  }),
);

it.effect('leaves out an answer that comes after the reader opened something else', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.resolve(FindSimilar, answer('one'));
    expect(story.model).toMatchObject({ beside: { place: { kind: 'comments' } } });
  }),
);

it.effect('says why there is no answer', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const failed = ReviewMessage.FailedSimilar({ version: 0, since: 0, message: 'No space left.' });

    story.resolve(FindSimilar, failed).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      similar: { problem: 'No space left.' },
      beside: { open: true, place: { kind: 'similar' } },
    });
  }),
);

it.effect('another list in a closed area has nothing behind it, but the same one keeps that', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const closed = ReviewMessage.FocusedDiff();

    const compare = (line: number) => {
      const lines = { old: [[line, line] as const], new: [] };

      story.send(ReviewMessage.ComparedLines({ index: 0, lines }));

      const { by, since } = story.pending
        .map(({ command }): unknown => command.args)
        .find(Schema.is(Asked)) ?? { by: '', since: 0 };

      story
        .resolve(FindSimilar, ReviewMessage.FoundSimilar({ version: 0, by, since, similar }))
        .resolve(EnterBeside, moved);
    };

    story.resolve(FindSimilar, answer('one', 7));
    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    compare(1);
    story.send(ReviewMessage.ClosedSimilar()).resolve(FocusDiff, closed);
    compare(1);
    expect(story.model).toMatchObject({ beside: { back: [{ kind: 'comments' }] } });

    story.send(ReviewMessage.ClosedSimilar()).resolve(FocusDiff, closed);
    compare(9);
    expect(story.model).toMatchObject({ beside: { place: { kind: 'similar' }, back: [] } });
  }),
);

it.effect('a second failure in a closed area has nothing behind it', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const fail = (since: number) => {
      const failed = ReviewMessage.FailedSimilar({ version: 0, since, message: 'No space left.' });

      story.send(compared).resolve(FindSimilar, failed).resolve(EnterBeside, moved);
    };

    story.resolve(ReadReview, loaded);
    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    fail(1);
    expect(story.model).toMatchObject({ beside: { back: [{ kind: 'comments' }] } });

    story.send(ReviewMessage.ClosedSimilar()).resolve(FocusDiff, ReviewMessage.FocusedDiff());
    fail(2);
    expect(story.model).toMatchObject({ beside: { open: true, back: [] } });
  }),
);
