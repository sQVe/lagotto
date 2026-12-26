import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded, review, spacedReview } from '../../../../tests/reviewStories.ts';
import { EnterBeside, FocusDiff } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveMarks } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

const moved = ReviewMessage.MovedFocus();

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story.resolve(ReadReview, loaded),
);

const file = { kind: 'file', index: 1 };

it.effect('Enter in the area moves the diff to that line, and Back undoes that', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ selected: 0, sequence: 0 });

    story.send(ReviewMessage.LocatedBeside({ index: 1, line: 3 }));

    expect(story.model).toMatchObject({
      selected: 1,
      act: 'leave',
      line: { side: 'right', line: 3 },
      beside: { open: true, place: file },
    });

    // Again, as in a double press, which must not take two steps back.
    story.send(ReviewMessage.LocatedBeside({ index: 1, line: 3 }));
    expect(story.model).toMatchObject({ act: 'line', beside: { back: [{ kind: 'diff' }] } });

    story.send(ReviewMessage.WentBack()).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      selected: 0,
      act: 'return',
      beside: { open: true, place: file, back: [] },
    });
  }),
);

it.effect('the diff goes back from anywhere, and the area stays as it is', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.LocatedBeside({ index: 1, line: 3 }));
    story.send(ReviewMessage.WentBackInDiff());

    const back = { selected: 0, act: 'return', beside: { place: file, back: [] } };

    expect(story.model).toMatchObject(back);
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject(back);
  }),
);

it.effect('the key for the area opens the current file when nothing was open', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { open: true, place: { index: 0 } } });
  }),
);

it.effect('the key for the area hides it, and shows it again with what it had', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.PressedBeside());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ beside: { open: false } });

    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      beside: { open: true, place: { kind: 'file', index: 1 } },
    });
  }),
);

it.effect('the key for the area opens nothing in a review without files', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const empty = { ...review, files: [] };

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...spacedReview, review: empty }));
    story.send(ReviewMessage.PressedBeside()).expectNone();
    expect(story.model).toMatchObject({ beside: { open: false } });
  }),
);

it.effect('marking a file beside the diff leaves the diff at its own file', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ToggledViewed({ index: 1, aside: true }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    expect(story.model).toMatchObject({ viewed: [1], selected: 0, sequence: 0 });
  }),
);

it.effect('the menu of the file beside the diff turns only that one', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.TurnedViewBeside({ index: 1 }));
    expect(story.model).toMatchObject({ sequence: 0, beside: { act: 'turnView', target: 1 } });

    story.send(ReviewMessage.TurnedWholeBeside({ index: 1 }));
    expect(story.model).toMatchObject({ sequence: 0, beside: { act: 'turnWhole', target: 1 } });
  }),
);
