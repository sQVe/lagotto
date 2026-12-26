import { it } from '@effect/vitest';
import { Effect } from 'effect';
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
