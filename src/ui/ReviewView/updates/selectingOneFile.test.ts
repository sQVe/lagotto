import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  answer,
  choices,
  foundLine,
  four,
  marks,
  move,
  pressSpace,
  startWithFour,
} from '../../../../tests/reviewStories.ts';
import { shownFiles } from '../../fileSelection.ts';
import { FocusDiff, KeepFocus } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveChoices, SaveMarks, SearchText } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

it.effect('one file alone gives way to the next one', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ listed: [2], selected: 2, act: 'visit' });
    story.send(ReviewMessage.PressedPreviousFile());
    expect(story.model).toMatchObject({ listed: [1], selected: 1 });
    story.send(ReviewMessage.PassedChanges({ index: 1, direction: -1 }));
    expect(story.model).toMatchObject({ listed: [0], act: 'last', target: 0 });
    story.send(ReviewMessage.PassedChanges({ index: 1, direction: 1 }));
    expect(story.model).toMatchObject({ listed: [0] });
    story.send(ReviewMessage.PassedChanges({ index: 0, direction: 1 }));
    expect(story.model).toMatchObject({ listed: [1], act: 'first', target: 1 });
    pressSpace(story, 1);
    expect(story.model).toMatchObject({ listed: [2], selected: 2, act: 'visit' });
  }),
);

it.effect('one file alone gives way when viewed files hide, until none is left', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PickedOnly({ index: 2 }));

    for (const index of [2, 3, 0]) {
      pressSpace(story, index);
    }

    expect(story.model).toMatchObject({ listed: [1], selected: 1 });
    expect(story.model).toMatchObject({ sections: [{}, { files: [1] }, { files: [0, 2, 3] }] });
    pressSpace(story, 1);
    expect(story.model).toMatchObject({ listed: [1], sections: [{}, { files: [] }, {}] });
    story.send(ReviewMessage.ClearedSelection());
    expect(story.model).toMatchObject({ listed: [] });
  }),
);

/** The files in the review area while each shows alone. */
const seen = ({ model }: Effect.Success<ReturnType<typeof startWithFour>>) =>
  model.state === 'ready' ? shownFiles(model) : undefined;

it.effect('one file at a time shows the first file, and a click shows another in its place', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    expect(seen(story)).toEqual([0]);
    story.send(ReviewMessage.ClickedFile({ index: 2 }));
    expect(seen(story)).toEqual([2]);
    expect(story.model).toMatchObject({ rows: [0, 1, 2, 3], selection: [], act: 'visit' });
    story.send(ReviewMessage.ViewedFile({ index: 0 }));
    expect(seen(story)).toEqual([2]);
  }),
);

it.effect('N, P, J, K and Space go on one file at a time', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    story.send(ReviewMessage.PressedNextFile());
    expect(seen(story)).toEqual([1]);
    story.send(ReviewMessage.PassedChanges({ index: 1, direction: 1 }));
    expect(seen(story)).toEqual([2]);
    expect(story.model).toMatchObject({ act: 'first' });
    story.send(ReviewMessage.PassedChanges({ index: 2, direction: -1 }));
    expect(seen(story)).toEqual([1]);
    expect(story.model).toMatchObject({ act: 'last' });
    story.send(ReviewMessage.PressedPreviousFile());
    expect(seen(story)).toEqual([0]);
    pressSpace(story, 0);
    expect(seen(story)).toEqual([1]);
  }),
);

it.effect('one file at a time still shows several files that are selected', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    expect(seen(story)).toEqual([0, 2]);
    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    expect(seen(story)).toEqual([2]);
    expect(story.model).toMatchObject({ selection: [] });
    story.send(ReviewMessage.ExtendedSelection({ files: [3], adding: false }));
    expect(story.model).toMatchObject({ selection: [0, 1, 2, 3] });
    story.send(ReviewMessage.ClearedSelection());
    expect(seen(story)).toEqual([2]);
    story.send(ReviewMessage.PickedOnly({ index: 3 }));
    expect(seen(story)).toEqual([3]);
    expect(story.model).toMatchObject({ selection: [], act: 'visit' });
  }),
);

it.effect('one file at a time goes on when a filter leaves out the current file', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    story.send(ReviewMessage.TypedOnly({ patterns: 'b/' }));
    expect(seen(story)).toEqual([2]);
    story.send(ReviewMessage.ClickedShowAll());
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(seen(story)).toEqual([2]);

    for (const index of [2, 3, 0]) {
      pressSpace(story, index);
    }

    expect(seen(story)).toEqual([1]);
    pressSpace(story, 1);
    expect(seen(story)).toEqual([]);
  }),
);

it.effect('one file at a time shows a done file that the reader goes to, and goes on from it', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    pressSpace(story, 0);
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    expect(seen(story)).toEqual([0]);
    story.send(ReviewMessage.PressedPreviousFile());
    expect(seen(story)).toEqual([1]);
  }),
);

it.effect('one file at a time goes on after R and L', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    move(story, ReviewMessage.ToggledReview({}));
    expect(seen(story)).toEqual([1]);
    move(story, ReviewMessage.ToggledReview({}));
    expect(seen(story)).toEqual([2]);
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    move(story, ReviewMessage.PutOff({}));
    expect(seen(story)).toEqual([1]);
    expect(story.model).toMatchObject({ waiting: [1, 0] });
    move(story, ReviewMessage.PutOff({}));
    expect(seen(story)).toEqual([0]);
  }),
);

it.effect('one file at a time goes to a file that is left after clearing, and back with undo', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    move(story, ReviewMessage.ToggledReview({ index: 3 }));
    move(story, ReviewMessage.PickedClear());
    expect(seen(story)).toEqual([3]);
    pressSpace(story, 3);
    expect(seen(story)).toEqual([]);

    const again = yield* startWithFour(true);

    move(again, ReviewMessage.PickedClear());
    expect(seen(again)).toEqual([]);
    move(again, ReviewMessage.PickedUndo());
    expect(seen(again)).toEqual([0]);
  }),
);

it.effect('marking another file from its menu leaves the one on screen', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);
    const done = ReviewMessage.SavedMarks({ marks: [{ index: 3, viewed: true }] });

    story.send(ReviewMessage.ToggledViewed({ index: 3 })).resolve(SaveMarks, done);
    expect(seen(story)).toEqual([0]);
  }),
);

it.effect('one file at a time searches every file, and a match shows its file', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);
    const search = { query: 'retry', hidden: [], opened: [], quiet: [] };

    story.send(ReviewMessage.PressedSearch({ again: false }));
    story.send(ReviewMessage.TypedQuery({ query: 'retry' }));
    story.expectExact(SearchText.make({ ...search, files: [0, 1, 2, 3] }));
    story.resolve(SearchText, answer('retry', [foundLine(1, 3), foundLine(3, 1)]));
    expect(seen(story)).toEqual([1]);
    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(seen(story)).toEqual([3]);
    expect(story.model).toMatchObject({ act: 'match' });
  }),
);

it.effect('turning one file at a time on and off keeps the reader in their file', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    const turn = (oneFile: boolean) => {
      story.send(ReviewMessage.PickedChoices({ changes: { oneFile } }));
      story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { oneFile } }));
    };

    story.send(ReviewMessage.ViewedFile({ index: 2 }));
    turn(true);
    expect(seen(story)).toEqual([2]);
    turn(false);
    expect(seen(story)).toEqual([0, 1, 2, 3]);
    expect(story.model).toMatchObject({ selected: 2, sequence: 0 });

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    turn(true);
    expect(seen(story)).toEqual([1]);
    expect(story.model).toMatchObject({ selection: [] });
  }),
);

it.effect(
  'turning one file at a time on during a search of one selected file searches them all',
  () =>
    Effect.gen(function* () {
      const story = yield* startWithFour();
      const search = { query: 'retry', hidden: [], opened: [], quiet: [] };
      const changes = { oneFile: true };

      story.send(ReviewMessage.PickedOnly({ index: 1 }));
      story.send(ReviewMessage.PressedSearch({ again: false }));
      story.send(ReviewMessage.TypedQuery({ query: 'retry' }));
      story.resolve(SearchText, answer('retry', [foundLine(1, 3)]));
      story.send(ReviewMessage.PickedChoices({ changes }));
      story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes }));
      story.expectExact(SearchText.make({ ...search, files: [0, 1, 2, 3] }));
      story.resolve(SearchText, answer('retry', [foundLine(1, 3), foundLine(3, 1)]));
      expect(seen(story)).toEqual([1]);
      expect(story.model).toMatchObject({ listed: [1, 3] });
    }),
);

it.effect('starting a search goes on from a file that only a pick kept in the list', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour(true);

    story.send(ReviewMessage.TypedOnly({ patterns: 'b/' }));
    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(seen(story)).toEqual([0]);
    story.send(ReviewMessage.PressedSearch({ again: false }));
    expect(seen(story)).toEqual([2]);
  }),
);

it.effect.each([
  [true, [0, 1], 2],
  [true, [0, 1, 2, 3], 0],
  [false, [0, 1], 2],
] as const)('one file at a time %s, with %j viewed, opens at file %i', ([oneFile, viewed, first]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: four,
        marks: { ...marks, viewed },
        choices: { ...choices('folder'), oneFile },
      }),
    );

    expect(story.model).toMatchObject({ selected: first, target: first });
  }),
);
