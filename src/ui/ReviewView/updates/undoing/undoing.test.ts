import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { foundSince, loaded, marks, move, review } from '../../../../../tests/reviewStories.ts';
import { linesFrom } from '../../../../core/lineRanges.ts';
import { ReviewMessage } from '../../definition.ts';
import { ReadAgain, ReadReview, SaveMarks, ShowLoaded, UseVersion } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

const undo = ReviewMessage.PickedUndo();
const redo = ReviewMessage.PickedRedo();
const used = ReviewMessage.UsedVersion();

const mark = (...numbers: number[]) =>
  ReviewMessage.MarkedLines({
    picked: [{ index: 0, lines: linesFrom([], numbers) }],
    viewed: true,
    go: false,
  });

const initialFiles = review.files.map((file) =>
  Object.assign({}, file, { additions: 5, deletions: 0, version: 'old' }),
);

const initial = { ...review, files: initialFiles };

const clearedElsewhere = ReviewMessage.LoadedAgain({
  version: 1,
  review: initial,
  marks,
  comments: { shown: [] },
});

const start = Effect.gen(function* () {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: initial }));

  return story;
});

it.effect('undo removes just the overlap’s new lines and a new step ends redo', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, mark(1, 2));
    move(story, mark(2, 3, 4));

    const sent = {
      marks: [{ index: 0, lines: linesFrom([], [3, 4]), quiet: false, viewed: false }],
    };

    story
      .send(undo)
      .expectExact(SaveMarks.make(sent))
      .resolve(SaveMarks, ReviewMessage.SavedMarks(sent));

    expect(story.model).toMatchObject({ parts: [{ lines: linesFrom([], [1, 2]), left: 3 }] });
    move(story, ReviewMessage.ToggledReview({ index: 1 }));
    story.send(redo);
    expect(story.model).toMatchObject({ future: [], told: 'Nothing to redo', waiting: [1] });
  }),
);

it.effect('undo puts a cleared file back in Done after a partial mark', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, ReviewMessage.MovedFiles({ files: [0], to: 'done' }));
    move(story, mark(2));
    move(story, undo);
    expect(story.model).toMatchObject({ cleared: [{ index: 0, changed: false }], parts: [] });
  }),
);

it.effect('undo and redo follow surviving lines past a reload and skip a lost step', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, mark(1, 2, 3));
    move(story, mark(4));

    const files = review.files
      .map((file) => Object.assign({}, file, { additions: 5, deletions: 0, version: 'new' }))
      .toReversed();

    const carried = [{ index: 0, lines: [[1, 2] as const, [3, 5] as const] }];
    const parts = [{ index: 1, lines: linesFrom([], [1, 2, 5]), left: 2 }];

    const again = ReviewMessage.LoadedAgain({
      version: 1,
      review: { ...review, files },
      marks: { ...marks, carried, parts },
      comments: { shown: [] },
    });

    story.send(ReviewMessage.RequestedLoad()).resolve(ReadAgain, again).resolve(UseVersion, used);
    move(story, undo);

    expect(story.model).toMatchObject({
      parts: [{ index: 1, lines: linesFrom([], [1]), left: 4 }],
      past: [],
      selected: 1,
      told: 'Undid: 2 of 3 lines viewed in one.ts',
    });

    move(story, redo);
    expect(story.model).toMatchObject({ parts });
  }),
);

it.effect('undoing a file mark leaves earlier lines removed in another window unmarked', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, mark(1));
    move(story, ReviewMessage.ToggledViewed({ index: 0 }));

    story
      .send(ReviewMessage.RequestedLoad())
      .resolve(ReadAgain, clearedElsewhere)
      .resolve(UseVersion, used);

    move(story, undo);
    expect(story.model).toMatchObject({ viewed: [], parts: [] });
    move(story, redo);
    expect(story.model).toMatchObject({ viewed: [], parts: [{ index: 0, left: 1 }] });
  }),
);

it.effect('undo of one removed line adds only that line back after a reload', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, ReviewMessage.ToggledViewed({ index: 0 }));
    const picked = [{ index: 0, lines: linesFrom([], [2]) }];
    move(story, ReviewMessage.MarkedLines({ picked, viewed: false, go: false }));

    story
      .send(ReviewMessage.RequestedLoad())
      .resolve(ReadAgain, clearedElsewhere)
      .resolve(UseVersion, used);

    move(story, undo);
    expect(story.model).toMatchObject({ viewed: [], parts: [{ ...picked[0], left: 4 }] });
    move(story, redo);
    expect(story.model).toMatchObject({ viewed: [], parts: [] });
  }),
);

const quietFiles = initial.files.map((file) =>
  Object.assign({}, file, {
    quiet: {
      first: 0,
      pages: [1],
      additions: 2,
      deletions: 0,
      shown: linesFrom([], [1, 2]),
      all: linesFrom([], [1, 2, 3, 4, 5]),
      starts: { quiet: [[1, 1] as const], whole: [[1, 1] as const] },
    },
  }),
);

const quietReview = { ...initial, files: quietFiles };

it.effect('counts only marked lines when other changes are hidden', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: quietReview }));

    move(story, mark(1));
    move(story, undo);
    expect(story.model).toMatchObject({ told: 'Undid: 1 line viewed in one.ts' });
  }),
);

const picture = (version: string) => ({
  ...review,
  files: [
    {
      path: 'image.png',
      status: 'A',
      group: 'code' as const,
      picture: true,
      first: 0,
      pages: [1],
      additions: 0,
      deletions: 0,
      version,
    },
  ],
});

it.effect('a viewed picture can be undone after returning from the new edits', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const whole = picture('whole');
    const since = { ...picture('edits'), since: 1 };

    const shown = ReviewMessage.LoadedAgain({
      version: 1,
      review: since,
      marks,
      comments: { shown: [] },
    });

    const back = ReviewMessage.LoadedAgain({
      version: 2,
      review: whole,
      marks: { ...marks, viewed: [0] },
      comments: { shown: [] },
    });

    const press = ReviewMessage.PressedSince();

    story
      .resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: whole }))
      .send(foundSince());

    story.send(press).resolve(ShowLoaded, shown).resolve(UseVersion, used);
    move(story, ReviewMessage.ToggledViewed({ index: 0 }));
    story.send(press).resolve(ShowLoaded, back).resolve(UseVersion, used);
    move(story, undo);
    expect(story.model).toMatchObject({ viewed: [] });
  }),
);

it.effect('redo finishes a quiet file when only hidden marks were lost elsewhere', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: quietReview }));
    move(story, mark(3));
    const picked = [{ index: 0, lines: linesFrom([], [1, 2]), quiet: true }];
    move(story, ReviewMessage.MarkedLines({ picked, viewed: true, go: false }));
    const reload = ReviewMessage.LoadedAgain({ ...clearedElsewhere, review: quietReview });

    story.send(ReviewMessage.RequestedLoad()).resolve(ReadAgain, reload).resolve(UseVersion, used);
    move(story, undo);
    move(story, redo);
    expect(story.model).toMatchObject({ viewed: [0], parts: [] });
  }),
);

it.effect('undo of a file mark keeps just the earlier marks still present', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, mark(1, 2));
    move(story, ReviewMessage.ToggledViewed({ index: 0 }));
    const parts = [{ index: 0, lines: linesFrom([], [2, 3, 4, 5]), left: 1 }];
    const reload = ReviewMessage.LoadedAgain({ ...clearedElsewhere, marks: { ...marks, parts } });

    story.send(ReviewMessage.RequestedLoad()).resolve(ReadAgain, reload).resolve(UseVersion, used);
    move(story, undo);

    expect(story.model).toMatchObject({
      viewed: [],
      parts: [{ index: 0, lines: linesFrom([], [2]), left: 4 }],
    });

    move(story, redo);
    expect(story.model).toMatchObject({ viewed: [], parts: [{ index: 0, left: 1 }] });
  }),
);

it.effect('a previous timer cannot clear an undo notice', () =>
  Effect.gen(function* () {
    const story = yield* start;
    move(story, mark(1));
    move(story, undo);
    story.send(ReviewMessage.CompletedNotice());
    expect(story.model).toMatchObject({ told: 'Undid: 1 line viewed in one.ts' });
  }),
);

it.effect('counts the visible lines when a whole file is marked with whitespace hidden', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: quietReview }));
    move(story, ReviewMessage.ToggledViewed({ index: 0 }));
    move(story, undo);
    expect(story.model).toMatchObject({ told: 'Undid: 2 lines viewed in one.ts' });
    const picked = [{ index: 0, lines: linesFrom([], [1, 2]), quiet: true }];
    move(story, ReviewMessage.MarkedLines({ picked, viewed: true, go: false }));
    move(story, undo);
    expect(story.model).toMatchObject({ past: [], future: [{ files: [{ total: 2 }] }] });
  }),
);

it.effect('undo of a complete quiet mark can clear the file without reading its lines', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, review: quietReview }));
    const picked = [{ index: 0, lines: linesFrom([], [1, 2]), quiet: true }];
    move(story, ReviewMessage.MarkedLines({ picked, viewed: true, go: false }));
    const reload = ReviewMessage.LoadedAgain({ ...clearedElsewhere, review: quietReview });

    story.send(ReviewMessage.RequestedLoad()).resolve(ReadAgain, reload).resolve(UseVersion, used);
    const sent = { marks: [{ index: 0, viewed: false }] };

    story
      .send(undo)
      .expectExact(SaveMarks.make(sent))
      .resolve(SaveMarks, ReviewMessage.SavedMarks(sent));
  }),
);
