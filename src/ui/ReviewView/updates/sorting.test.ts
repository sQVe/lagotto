import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  hiding,
  loaded,
  marks,
  mixed,
  move,
  place,
  press,
  pressSpace,
  startFilter,
  startWithFour,
} from '../../../../tests/reviewStories.ts';
import { linesFrom } from '../../../core/lineRanges.ts';
import type { Placed } from '../../../core/review.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { FileTree } from '../../../kit/FileTree/FileTree.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveMarks } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

it.effect('files are sorted in the queue, and Space starts with the first of them', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    const save = (
      changes: Pick<Parameters<typeof SaveMarks.make>[0], 'places'>,
      viewed: number[] = [],
    ) => {
      const sent = { marks: viewed.map((index) => ({ index, viewed: true })), ...changes };

      story.expectExact(SaveMarks.make(sent)).resolve(SaveMarks, ReviewMessage.SavedMarks(sent));
    };

    story.send(ReviewMessage.ToggledReview({}));
    save({ places: [place(0)] });
    expect(story.model).toMatchObject({ listed: [0, 1, 2], selected: 1, act: 'visit' });

    story.send(ReviewMessage.ToggledReview({ index: 2 }));
    save({ places: [place(2)] });
    expect(story.model).toMatchObject({ listed: [0, 2, 1], selected: 1 });

    story.send(ReviewMessage.PutOff({}));
    expect(story.model).toMatchObject({ listed: [0, 2, 1], selected: 1 });

    story.send(ReviewMessage.ClickedFile({ index: 0 })).send(ReviewMessage.PutOff({}));
    save({ places: [place(0, true)] });
    expect(story.model).toMatchObject({ listed: [2, 0, 1], selected: 2 });

    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(press(1));
    save({}, [1]);
    expect(story.model).toMatchObject({ listed: [2, 0], selected: 2, act: 'visit' });
  }),
);

it.effect('Q adds a file to the queue, Shift+Q moves it to the end, and L does neither', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const save = (places: readonly (typeof Placed.Type)[]) => {
      const sent = { marks: [], places };

      scene.expectExact(SaveMarks.make(sent)).resolve(SaveMarks, ReviewMessage.SavedMarks(sent));
    };

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.fireDocument('keydown', { key: 'l' }).expectIgnored();
    scene.fireDocument('keydown', { key: 'q' });
    save([place(0)]);
    scene.fireDocument('keydown', { key: 'q' });
    save([place(1)]);
    scene.fireDocument('keydown', { key: 'l' }).expectIgnored();
    scene.childEmit(FileTree, { _tag: 'Selected', index: 0 });
    scene.fireDocument('keydown', { key: 'Q', shift: true });
    save([place(0, true)]);
  }),
);

it.effect('after one G, Q does nothing, also with Shift, unless it comes a second later', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const type = (key: string, timeStamp: number) => {
      const shift = key === 'Shift' || key !== key.toLowerCase();

      return scene.fireDocument('keydown', { key, shift, timeStamp });
    };

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    type('g', 0).expectHandled();
    type('q', 900).expectHandled();
    type('g', 2000).expectHandled();
    type('Shift', 2300).expectIgnored();
    type('Q', 2400).expectHandled();

    // Nothing was saved until here.
    const sent = { marks: [], places: [place(0)] };

    type('g', 4000).expectHandled();
    type('q', 5100);
    scene.expectExact(SaveMarks.make(sent)).resolve(SaveMarks, ReviewMessage.SavedMarks(sent));
  }),
);

it.effect('a click on a checkbox goes on to the file that takes its place, not to the queue', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledReview({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    story.send(ReviewMessage.ToggledViewed({ index: 1 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    expect(story.model).toMatchObject({ listed: [0, 2], selected: 2, act: 'pick' });
  }),
);

it.effect('Clear the rest takes the files that nobody began, and undo brings them back', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('guide.md');

    const save = (indices: number[], where: 'cleared' | 'uncleared') => {
      const sent = { marks: [], places: indices.map((index) => ({ index, place: where })) };

      story.expectExact(SaveMarks.make(sent)).resolve(SaveMarks, ReviewMessage.SavedMarks(sent));
    };

    story.send(ReviewMessage.PickedClear());
    save([0, 1], 'cleared');

    expect(story.model).toMatchObject({
      listed: [],
      hidden: [2],
      viewed: [],
      cleared: [{ index: 0 }, { index: 1 }],
      undoable: [0, 1],
      reached: '2 files cleared',
    });

    story.send(ReviewMessage.PickedClear());
    expect(story.model).toMatchObject({ undoable: [0, 1] });

    story.send(ReviewMessage.PickedUndo());
    save([0, 1], 'uncleared');
    expect(story.model).toMatchObject({ listed: [0, 1], selected: 0, cleared: [], undoable: [] });
  }),
);

it.effect(
  'Clear the rest leaves the queue and files viewed in part, and goes on to one of them',
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});
      const parts = [{ index: 1, lines: { old: [], new: [[1, 1] as const] }, left: 1 }];
      const queue = [{ index: 2, off: false }];

      story.resolve(
        ReadReview,
        ReviewMessage.LoadedReview({
          comments: { shown: [] },
          repositories: [],
          review: mixed,
          marks: { ...marks, parts, queue },
          choices: hiding(''),
        }),
      );

      story.send(ReviewMessage.ClickedFile({ index: 0 }));

      const sent = { marks: [], places: [{ index: 0, place: 'cleared' as const }] };

      story.send(ReviewMessage.PickedClear()).expectExact(SaveMarks.make(sent));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks(sent));
      expect(story.model).toMatchObject({ listed: [2, 1], selected: 2, act: 'visit' });

      story.send(ReviewMessage.ToggledReview({ index: 1 }));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
      expect(story.model).toMatchObject({ cleared: [{ index: 0 }], undoable: [] });
    }),
);

it.effect('a move that is not saved goes with the next save, as the file is by then', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');
    const lost = { marks: [], places: [place(0)] };

    story.send(ReviewMessage.ToggledReview({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.FailedMarks({ ...lost, message: 'Disk full' }));
    expect(story.model).toMatchObject({ unsavedPlaces: [0], marksProblem: 'Disk full' });

    const both = {
      marks: [{ index: 0, viewed: true }],
      places: [{ index: 0, place: 'files' as const }],
    };

    story.send(ReviewMessage.ToggledViewed({ index: 0 })).expectExact(SaveMarks.make(both));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks(both));
    expect(story.model).toMatchObject({ unsavedPlaces: [], marksProblem: undefined });
  }),
);

it.effect(
  'cleared files that are not saved go as cleared with the next save, which ends undo',
  () =>
    Effect.gen(function* () {
      const story = yield* startFilter('guide.md');
      const cleared = [0, 1].map((index) => ({ index, place: 'cleared' as const }));
      const lost = { marks: [], places: cleared };

      story.send(ReviewMessage.PickedClear());
      story.resolve(SaveMarks, ReviewMessage.FailedMarks({ ...lost, message: 'Disk full' }));

      expect(story.model).toMatchObject({
        unsavedPlaces: [0, 1],
        undoable: [0, 1],
        marksProblem: 'Disk full',
      });

      const both = { marks: [{ index: 2, viewed: true }], places: cleared };

      story.send(ReviewMessage.ToggledViewed({ index: 2 })).expectExact(SaveMarks.make(both));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks(both));
      expect(story.model).toMatchObject({ unsavedPlaces: [], undoable: [], cleared: [{}, {}] });
    }),
);

it.effect('a file that could not be saved out of the queue is no longer there after a clear', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('guide.md');

    const fail = (places: readonly (typeof Placed.Type)[]) => {
      const lost = { marks: [], places };

      story.expectExact(SaveMarks.make(lost));
      story.resolve(SaveMarks, ReviewMessage.FailedMarks({ ...lost, message: 'Disk full' }));
    };

    move(story, ReviewMessage.ToggledReview({ index: 1 }));
    story.send(ReviewMessage.ToggledReview({ index: 1 }));
    fail([{ index: 1, place: 'files' }]);

    story.send(ReviewMessage.PickedClear());

    fail([
      { index: 1, place: 'cleared', waited: true },
      { index: 0, place: 'cleared' },
    ]);

    const undone = {
      marks: [],
      places: [
        { index: 1, place: 'files' as const },
        { index: 0, place: 'uncleared' as const },
      ],
    };

    story.send(ReviewMessage.PickedUndo()).expectExact(SaveMarks.make(undone));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks(undone));
    expect(story.model).toMatchObject({ waiting: [], cleared: [], unsavedPlaces: [] });
  }),
);

it.effect('putting a file off goes on to the next selected one in the queue', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    for (const index of [0, 3, 2]) {
      move(story, ReviewMessage.ToggledReview({ index }));
    }

    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    move(story, ReviewMessage.PutOff({ index: 0 }));

    expect(story.model).toMatchObject({ listed: [2, 0], selected: 2, waiting: [3, 2, 0] });
  }),
);

it.effect('a selected file is still in the queue while a search by name does not match it', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.ToggledReview({ index: 0 }));
    move(story, ReviewMessage.ToggledReview({ index: 2 }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    story.send(ReviewMessage.TypedQuery({ query: 'nothing' }));
    expect(story.model).toMatchObject({ sections: [{ files: [] }, {}, {}], waiting: [0, 2] });
    move(story, ReviewMessage.PutOff({ index: 0 }));
    expect(story.model).toMatchObject({ listed: [2, 0], selected: 2, waiting: [2, 0] });
  }),
);

it.effect('every selected file goes to the queue, or all go back, and the selection ends', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const both = ReviewMessage.ToggledFiles({ files: [2] });

    move(story, ReviewMessage.ToggledReview({ index: 2 }));
    story.send(both);
    move(story, ReviewMessage.ToggledReview({}));

    expect(story.model).toMatchObject({
      selection: [],
      selected: 0,
      sections: [{ files: [2, 0] }, { files: [1, 3] }, {}],
    });

    story.send(both);
    move(story, ReviewMessage.ToggledReview({}));
    expect(story.model).toMatchObject({ selection: [], sections: [{ files: [] }, {}, {}] });
  }),
);

it.effect('every selected file in the queue goes to its end, in their order', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    for (const index of [0, 3, 2]) {
      move(story, ReviewMessage.ToggledReview({ index }));
    }

    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.ToggledFiles({ files: [3] }));
    move(story, ReviewMessage.PutOff({}));
    expect(story.model).toMatchObject({ selection: [], selected: 0, waiting: [2, 0, 3] });
  }),
);

it.effect(
  'R acts on the files of the folder that the keyboard is on, and on none at a heading',
  () =>
    Effect.gen(function* () {
      const story = yield* startWithFour();

      story.send(ReviewMessage.FocusedFolder({ files: [2, 3] }));
      const { sequence } = story.model as { sequence: number };

      story.send(ReviewMessage.PickedViewed());
      expect(story.model).toMatchObject({ viewed: [], sequence });
      move(story, ReviewMessage.ToggledReview({}));
      expect(story.model).toMatchObject({ selected: 0, waiting: [2, 3] });

      story.send(ReviewMessage.FocusedFolder({ files: [] })).send(ReviewMessage.ToggledReview({}));
      expect(story.model).toMatchObject({ waiting: [2, 3] });

      story.send(ReviewMessage.FocusedFolder({}));
      move(story, ReviewMessage.ToggledReview({}));
      expect(story.model).toMatchObject({ waiting: [2, 3, 0] });
    }),
);

it.effect('files move before another one in the queue, and to Done as not read', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.MovedFiles({ files: [3, 2], to: 'review' }));
    move(story, ReviewMessage.MovedFiles({ files: [1], to: 'review', before: 3 }));
    expect(story.model).toMatchObject({ waiting: [2, 1, 3], selected: 0 });

    const sent = { marks: [], places: [{ index: 1, place: 'cleared' as const, waited: true }] };

    story.send(ReviewMessage.MovedFiles({ files: [1], to: 'done' }));
    story.expectExact(SaveMarks.make(sent)).resolve(SaveMarks, ReviewMessage.SavedMarks(sent));
    expect(story.model).toMatchObject({ waiting: [2, 3], cleared: [{ index: 1 }], undoable: [1] });

    move(story, ReviewMessage.PickedUndo());
    expect(story.model).toMatchObject({ waiting: [2, 1, 3], cleared: [], undoable: [] });
    move(story, ReviewMessage.MovedFiles({ files: [1], to: 'done' }));

    move(story, ReviewMessage.PutBackCleared());
    expect(story.model).toMatchObject({ cleared: [], sections: [{}, { files: [0, 1] }, {}] });
  }),
);

it.effect('says where files are after they are dropped in a list', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const done = ReviewMessage.SavedMarks({ marks: [] });

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(FileTree, { _tag: 'Dropped', files: [0], section: 'Queue' });
    scene.resolve(SaveMarks, done).expect(Locator.text('1 of 1 in queue')).toExist();
    scene.childEmit(FileTree, { _tag: 'Dropped', files: [1], section: 'Queue' });
    scene.resolve(SaveMarks, done).expect(Locator.text('2 of 2 in queue')).toExist();
    scene.childEmit(FileTree, { _tag: 'Dropped', files: [1], section: 'Queue', before: 0 });
    scene.resolve(SaveMarks, done).expect(Locator.text('1 of 2 in queue')).toExist();

    scene
      .childEmit(FileTree, { _tag: 'Dropped', files: [1], section: 'Files' })
      .resolve(SaveMarks, done);

    scene.childEmit(FileTree, { _tag: 'Dropped', files: [0], section: 'Done' });
    scene.resolve(SaveMarks, done).expect(Locator.text('0 of 2 viewed, 1 not read')).toExist();
  }),
);

it.effect('files that are dropped beside themselves in the queue stay in their place', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.MovedFiles({ files: [0, 1, 2, 3], to: 'review' }));
    move(story, ReviewMessage.MovedFiles({ files: [1, 2], to: 'review', before: 2 }));
    expect(story.model).toMatchObject({ waiting: [0, 1, 2, 3] });
  }),
);

it.effect(
  'a file from the queue that was not saved as cleared is still from the queue next time',
  () =>
    Effect.gen(function* () {
      const story = yield* startWithFour();
      const lost = { marks: [], places: [{ index: 1, place: 'cleared' as const, waited: true }] };
      const unsaved = ReviewMessage.FailedMarks({ ...lost, message: 'Disk full' });

      move(story, ReviewMessage.MovedFiles({ files: [1], to: 'review' }));
      story.send(ReviewMessage.MovedFiles({ files: [1], to: 'done' })).resolve(SaveMarks, unsaved);

      const both = { ...lost, marks: [{ index: 2, viewed: true }] };

      story.send(ReviewMessage.ToggledViewed({ index: 2 })).expectExact(SaveMarks.make(both));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks(both));
    }),
);

it.effect('selected files that a filter hides are still in the queue', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.MovedFiles({ files: [0, 2], to: 'review' }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    story.send(ReviewMessage.TypedOnly({ patterns: 'nothing' }));
    move(story, ReviewMessage.ToggledReview({}));
    expect(story.model).toMatchObject({ queue: [], selection: [] });
  }),
);

it.effect('retrying a failed sort keeps the following file separate from the move', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const places = [place(1), { ...place(0), following: true as const }];
    const changes = { marks: [], places };

    move(story, ReviewMessage.MovedFiles({ files: [0, 1], to: 'review' }));
    story.send(ReviewMessage.MovedFiles({ files: [1], to: 'review', before: 0 }));
    story.expectExact(SaveMarks.make(changes));
    story.resolve(SaveMarks, ReviewMessage.FailedMarks({ ...changes, message: 'Disk full' }));
    story.send(ReviewMessage.ToggledViewed({ index: 2 }));
    story.expectExact(SaveMarks.make({ marks: [{ index: 2, viewed: true }], places }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 2, viewed: true }] }));
  }),
);

it.effect('Shift selects from the current file after the one before it moves to the queue', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    move(story, ReviewMessage.ToggledReview({}));
    story.send(ReviewMessage.ExtendedSelection({ files: [3], adding: false }));
    expect(story.model).toMatchObject({ listed: [2, 3], selected: 2 });
  }),
);

it.effect('one file alone gives way when it moves to the queue, or is put off there', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    move(story, ReviewMessage.ToggledReview({}));

    expect(story.model).toMatchObject({
      listed: [2],
      selected: 2,
      sections: [{ files: [1] }, {}, {}],
    });

    move(story, ReviewMessage.ToggledReview({}));
    expect(story.model).toMatchObject({ listed: [3], sections: [{ files: [1, 2] }, {}, {}] });

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    move(story, ReviewMessage.PutOff({}));
    expect(story.model).toMatchObject({ listed: [2], sections: [{ files: [2, 1] }, {}, {}] });
    pressSpace(story, 2);

    expect(story.model).toMatchObject({
      listed: [1],
      selected: 1,
      sections: [{ files: [1] }, {}, {}],
    });
  }),
);

it.effect(
  'selected files stay in the diff when they move to the queue, and nothing leaves them',
  () =>
    Effect.gen(function* () {
      const story = yield* startWithFour();

      move(story, ReviewMessage.ToggledReview({ index: 3 }));
      story.send(ReviewMessage.ToggledFiles({ files: [2] }));
      expect(story.model).toMatchObject({ listed: [0, 2], selected: 0 });
      move(story, ReviewMessage.ToggledReview({ index: 0 }));
      expect(story.model).toMatchObject({ listed: [0, 2], selected: 2 });
      move(story, ReviewMessage.ToggledReview({ index: 2 }));

      expect(story.model).toMatchObject({
        listed: [0, 2],
        sections: [{ files: [3, 0, 2] }, {}, {}],
      });

      move(story, ReviewMessage.PutOff({ index: 3 }));

      expect(story.model).toMatchObject({
        listed: [0, 2],
        sections: [{ files: [0, 2, 3] }, {}, {}],
      });

      story.send(ReviewMessage.ClickedFile({ index: 2 }));
      move(story, ReviewMessage.PutOff({ index: 2 }));
      expect(story.model).toMatchObject({ selected: 2, sections: [{ files: [0, 3, 2] }, {}, {}] });
      pressSpace(story, 2);
      expect(story.model).toMatchObject({ listed: [0, 2], selected: 0 });
    }),
);

it.effect(
  'clearing the rest leaves the selected files in Files, and undo leaves them selected',
  () =>
    Effect.gen(function* () {
      const story = yield* startWithFour();

      move(story, ReviewMessage.ToggledReview({ index: 3 }));
      story.send(ReviewMessage.ToggledFiles({ files: [2] }));
      move(story, ReviewMessage.PickedClear());

      expect(story.model).toMatchObject({
        listed: [0, 2],
        selected: 0,
        sections: [{ files: [3] }, { files: [0, 2] }, { files: [1] }],
      });

      story.send(ReviewMessage.ClearedSelection());
      expect(story.model).toMatchObject({ listed: [3, 0, 2], selected: 0 });
      story.send(ReviewMessage.ToggledFiles({ files: [1] }));
      move(story, ReviewMessage.PickedUndo());

      expect(story.model).toMatchObject({
        listed: [0, 1],
        selected: 0,
        sections: [{ files: [3] }, { files: [0, 1, 2] }, { files: [] }],
      });
    }),
);

it.effect('sorting moves the selection past one neighbour at a time and stops at both ends', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const down = ReviewMessage.SortedFile({ index: 1, by: 1 });
    const up = ReviewMessage.SortedFile({ index: 0, by: -1 });

    move(story, ReviewMessage.MovedFiles({ files: [0, 1, 2, 3], to: 'review' }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    move(story, down);
    expect(story.model).toMatchObject({ waiting: [2, 0, 1, 3], selection: [0, 1] });
    move(story, down);
    story.send(down);
    expect(story.model).toMatchObject({ waiting: [2, 3, 0, 1] });
    move(story, up);
    move(story, up);
    story.send(up);
    expect(story.model).toMatchObject({ waiting: [0, 1, 2, 3], selection: [0, 1] });
  }),
);

it.effect('sorting gathers separated files in queue order only from a selected row', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.MovedFiles({ files: [0, 1, 2, 3], to: 'review' }));
    story.send(ReviewMessage.ClickedFile({ index: 2 }));
    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    move(story, ReviewMessage.SortedFile({ index: 3, by: -1 }));
    expect(story.model).toMatchObject({ waiting: [0, 1, 3, 2] });
    move(story, ReviewMessage.SortedFile({ index: 3, by: 1 }));
    move(story, ReviewMessage.SortedFile({ index: 0, by: 1 }));
    expect(story.model).toMatchObject({ waiting: [1, 3, 0, 2] });
  }),
);

it.effect('sorting leaves a file viewed while the queue still shows it finishing', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const picked = [{ index: 0, lines: linesFrom([], [1]), viewed: true }];

    move(story, ReviewMessage.MovedFiles({ files: [0, 1, 2], to: 'review' }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    story.send(ReviewMessage.MarkedLines({ picked, viewed: true, go: true }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: picked }));
    expect(story.model).toMatchObject({ finishing: { files: [0] }, selection: [0, 1] });
    move(story, ReviewMessage.SortedFile({ index: 1, by: 1 }));
    expect(story.model).toMatchObject({ viewed: [0], waiting: [2, 1] });
  }),
);

it.effect('sorting moves hidden queue selections and announces the visible place', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.MovedFiles({ files: [0, 1, 2], to: 'review' }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    story.send(ReviewMessage.TypedQuery({ query: 'one' }));
    move(story, ReviewMessage.SortedFile({ index: 0, by: 1 }));
    expect(story.model).toMatchObject({ waiting: [2, 0, 1], reached: '2 of 2 in queue' });
  }),
);
