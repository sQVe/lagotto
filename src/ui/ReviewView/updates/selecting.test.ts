import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  answer,
  savedHide,
  choices,
  foundLine,
  hiding,
  loaded,
  marks,
  mixed,
  pressSpace,
  review,
  startWithFour,
} from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { FileTree } from '../../../kit/FileTree/FileTree.ts';
import { FileFilter } from '../../FileFilter.ts';
import { EnterDrawn, FocusDiff, FocusSearch, KeepFocus } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveChoices, SaveMarks, SearchText } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

it.effect('selects the first change and follows file selection', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.expectExact(ReadReview).resolve(ReadReview, loaded);
    expect(story.model).toMatchObject({ selected: 0 });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 1 });
  }),
);

it.effect('opens another file from the list', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene
      .resolve(ReadReview, loaded)
      .expectMount(ResizePanel({}))
      .childEmit(FileTree, { _tag: 'Selected', index: 1 })
      .expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yaml, Added' }))
      .toExist();
  }),
);

it.effect.prop(
  'the last file selected wins regardless of earlier clicks',
  [Schema.Array(Schema.Literals([0, 1]))],
  ([indices]) =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});
      story.resolve(ReadReview, loaded);

      for (const index of indices) {
        story.send(ReviewMessage.ClickedFile({ index }));
      }

      expect(story.model).toMatchObject({ selected: indices.at(-1) ?? 0 });
    }),
);

it.effect('remembers the files jumped from, also after scrolling, the newest first', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks,
        choices: choices('kind'),
      }),
    );

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ recent: [0] });
    story.send(ReviewMessage.ViewedFile({ index: 2 }));
    expect(story.model).toMatchObject({ recent: [0] });
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    expect(story.model).toMatchObject({ recent: [2] });
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    expect(story.model).toMatchObject({ recent: [2] });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ recent: [0, 2] });
    story.send(ReviewMessage.ViewedFile({ index: 0 }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    expect(story.model).toMatchObject({ recent: [0, 2] });
  }),
);

it.effect('Shift selects from the current file after the one before it is viewed', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    pressSpace(story, 0);
    story.send(ReviewMessage.ExtendedSelection({ files: [2], adding: false }));
    expect(story.model).toMatchObject({ listed: [1, 2], selected: 1 });
  }),
);

it.effect('a search does not keep a viewed file in the diff after the selection ends', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    pressSpace(story, 0);
    pressSpace(story, 1);
    story.send(ReviewMessage.TypedQuery({ query: 'a' })).send(ReviewMessage.ClearedSearch());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ listed: [0, 1], pinned: undefined });
    story.send(ReviewMessage.ClearedSelection());
    expect(story.model).toMatchObject({ listed: [2, 3], selected: 2 });
  }),
);

it.effect('the first file selected joins the current one, and the list keeps every file', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    expect(story.model).toMatchObject({ rows: [0, 1, 2, 3], listed: [0, 2] });
    expect(story.model).toMatchObject({ selected: 0, sequence: 0 });
    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2], selected: 0, sequence: 0 });
    story.send(ReviewMessage.ToggledFiles({ files: [0, 2] }));
    expect(story.model).toMatchObject({ listed: [1], selected: 1 });
    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2, 3], selection: [] });
  }),
);

it.effect('selecting the current file leaves the reader where they are', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    expect(story.model).toMatchObject({ listed: [0], selected: 0, sequence: 0 });
    story.send(ReviewMessage.ClearedSelection());
    expect(story.model).toMatchObject({ listed: [0, 1, 2, 3], selected: 0, sequence: 0 });
  }),
);

it.effect('a folder is added until all its files are selected, and then taken away', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    story.send(ReviewMessage.ToggledFiles({ files: [0, 1] }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2] });
    story.send(ReviewMessage.ToggledFiles({ files: [0, 1] }));
    expect(story.model).toMatchObject({ listed: [2] });
  }),
);

it.effect('Shift selects from the last file clicked, in either direction', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ViewedFile({ index: 3 }));
    story.send(ReviewMessage.ExtendedSelection({ files: [2], adding: false }));
    expect(story.model).toMatchObject({ listed: [1, 2], selected: 1 });
    story.send(ReviewMessage.ExtendedSelection({ files: [0], adding: false }));
    expect(story.model).toMatchObject({ listed: [0, 1] });
    story.send(ReviewMessage.ToggledFiles({ files: [3] }));
    story.send(ReviewMessage.ExtendedSelection({ files: [2], adding: true }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2, 3] });
    story.send(ReviewMessage.ExtendedSelection({ files: [1], from: [0], adding: false }));
    expect(story.model).toMatchObject({ listed: [0, 1] });
  }),
);

it.effect('a click on a selected file goes to it, and on another one shows every file', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    story.send(ReviewMessage.ClickedFile({ index: 2 }));
    expect(story.model).toMatchObject({ listed: [0, 2], selected: 2 });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2, 3], selected: 1, act: 'visit' });
  }),
);

it.effect('a file that was not read stays where the reader is when they mark a part of it', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const long = {
      ...mixed,
      files: mixed.files.map((file) => Object.assign({}, file, { additions: 2 })),
    };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: long,
        marks,
        choices: hiding(''),
      }),
    );

    story.send(ReviewMessage.PickedClear());
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ listed: [1], visiting: 1 });

    const { sequence } = story.model as { sequence: number };
    const lines = { old: [], new: [[1, 1] as const] };

    story.send(
      ReviewMessage.MarkedLines({ picked: [{ index: 1, lines }], viewed: true, go: true }),
    );

    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    expect(story.model).toMatchObject({ listed: [1], selected: 1, visiting: undefined, sequence });
  }),
);

it.effect('Space goes on from a viewed file and never takes its mark back', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    pressSpace(story, 0);
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    expect(story.model).toMatchObject({ selected: 0 });
    story.send(ReviewMessage.SkippedFile({ index: 0 }));
    expect(story.model).toMatchObject({ viewed: [0], selected: 1, act: 'visit' });

    [1, 2, 3].forEach((index) => {
      pressSpace(story, index);
    });

    const { sequence, selected } = story.model as { sequence: number; selected: number };

    story.send(ReviewMessage.SkippedFile({ index: selected }));
    expect(story.model).toMatchObject({ viewed: [0, 1, 2, 3], selected, sequence });
  }),
);

it.effect('Shift+J, Shift+K and Space stay within several selected files', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ToggledFiles({ files: [3] }));
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ listed: [1, 3], selected: 3 });
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ listed: [1, 3], selected: 3 });
    story.send(ReviewMessage.PassedChanges({ index: 3, direction: 1 }));
    expect(story.model).toMatchObject({ listed: [1, 3], selected: 3 });
    pressSpace(story, 3);
    expect(story.model).toMatchObject({ listed: [1, 3], selected: 1 });
    pressSpace(story, 1);
    expect(story.model).toMatchObject({ listed: [1, 3], viewed: [3, 1] });
  }),
);

it.effect('the review goes on after selected files that are all viewed and hidden', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0, 1] }));
    pressSpace(story, 0);
    pressSpace(story, 1);
    expect(story.model).toMatchObject({ listed: [0, 1], selection: [0, 1] });
    story.send(ReviewMessage.ClearedSelection());
    expect(story.model).toMatchObject({ listed: [2, 3], selected: 2, act: 'visit' });
  }),
);

it.effect('marking another file from its menu leaves the selected files alone', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const done = ReviewMessage.SavedMarks({ marks: [{ index: 3, viewed: true }] });

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    story.send(ReviewMessage.ToggledViewed({ index: 3 })).resolve(SaveMarks, done);
    expect(story.model).toMatchObject({ listed: [1], selected: 1, act: 'visit', viewed: [3] });
  }),
);

it.effect('a search by name finds files to select, and leaves the selected ones on screen', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    story.send(ReviewMessage.TypedQuery({ query: 'two' }));
    expect(story.model).toMatchObject({ rows: [1, 3], listed: [0], selected: 0 });
    story.send(ReviewMessage.ToggledFiles({ files: [3] }));
    story.send(ReviewMessage.TypedQuery({ query: '' }));
    expect(story.model).toMatchObject({ rows: [0, 1, 2, 3], listed: [0, 3] });
  }),
);

it.effect('a text search covers the selected files, and all of them again afterwards', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const search = { query: 'retry', hidden: [], opened: [], quiet: [] };

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    story.send(ReviewMessage.TypedText({ text: 'retry' }));
    story.expectExact(SearchText.make({ ...search, files: [1] }));
    story.resolve(SearchText, answer('retry', [foundLine(1, 3)]));
    expect(story.model).toMatchObject({ listed: [1] });

    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ listed: [2], selected: 2 });
    story.expectExact(SearchText.make({ ...search, files: [2] }));
    story.resolve(SearchText, answer('retry', []));
    story.resolve(EnterDrawn, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ listed: [2], selection: [2] });

    story.send(ReviewMessage.ClearedSelection());
    story.expectExact(SearchText.make({ ...search, files: [0, 1, 2, 3] }));
    story.resolve(SearchText, answer('retry', [foundLine(1, 3), foundLine(3, 1)]));
    expect(story.model).toMatchObject({ listed: [0, 1, 2, 3], selection: [] });
  }),
);

it.effect('the selection and the filter each have their own way back', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const count = HtmlLocator.role('status');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(FileTree, { _tag: 'ToggledFiles', files: [0] });
    scene.expect(count).toHaveText('1 of 2 selected');
    scene.childEmit(FileFilter, { _tag: 'PickedKind', kind: 'Generated' });
    scene.expect(count).toHaveText('1 of 2 selected');
    scene.expect(Locator.text('Every selected file is hidden.')).toExist();

    scene.click('Show all files');
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expect(count).toHaveText('1 of 2 files');

    scene.childEmit(FileTree, { _tag: 'ToggledFiles', files: [1] });
    scene.click(HtmlLocator.role('button', { name: 'Show 1 hidden' }));
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());
    scene.expect(count).toHaveText('1 of 2 selected');
    scene.click(HtmlLocator.role('button', { name: 'Clear selection' }));
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expect(count).toHaveText('2 files');
  }),
);

it.effect('Escape in the list clears a search first, and then ends the selection', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const count = HtmlLocator.role('status');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(FileTree, { _tag: 'ToggledFiles', files: [0] });
    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'one' });
    scene.childEmit(FileTree, { _tag: 'PressedEscape' });
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expect(count).toHaveText('1 of 2 selected');
    scene.childEmit(FileTree, { _tag: 'PressedEscape' });
    scene.expect(count).toHaveText('2 files');
  }),
);

it.effect('a click that ends the selection during a text search searches every file', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();
    const search = { query: 'retry', hidden: [], opened: [], quiet: [] };

    story.send(ReviewMessage.PickedOnly({ index: 0 }));
    story.send(ReviewMessage.TypedText({ text: 'retry' }));
    story.send(ReviewMessage.ClickedFile({ index: 2 }));
    story.expectExact(SearchText.make({ ...search, files: [0, 1, 2, 3] }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(2, 1)]));
    expect(story.model).toMatchObject({ selected: 2, selection: [] });
  }),
);

it.effect('one file alone gives way from its place, also when the list leaves it out', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PickedOnly({ index: 2 }));
    story.send(ReviewMessage.PickedChoices({ changes: { hide: 'b/one.ts' } }));

    story.resolve(SaveChoices, savedHide('b/one.ts'));

    expect(story.model).toMatchObject({ listed: [], selection: [2] });
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ listed: [3], selected: 3 });
    story.send(ReviewMessage.PressedPreviousFile());
    expect(story.model).toMatchObject({ listed: [1], selected: 1 });
  }),
);

it.effect('taking away the last selected file that shows ends the selection', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0, 1] }));
    story.send(ReviewMessage.PickedChoices({ changes: { hide: 'a/one.ts' } }));

    story.resolve(SaveChoices, savedHide('a/one.ts'));

    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ listed: [1], selected: 1 });
    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    expect(story.model).toMatchObject({ listed: [1, 2, 3], selection: [] });
  }),
);

it.effect('taking away the current file goes to the next selected one, and stays there', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    expect(story.model).toMatchObject({ listed: [2], selected: 2, act: 'visit', target: 2 });
    story.send(ReviewMessage.ClearedSelection());
    expect(story.model).toMatchObject({ listed: [0, 1, 2, 3], selected: 2 });
  }),
);

it.effect('a reader who is done in the list goes on in the diff', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PassedList()).expectExact(FocusDiff);
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
  }),
);

it.effect('clearing the selection with its button leaves the focus where Escape helps', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    story.send(ReviewMessage.ClickedClearSelection());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());

    story.send(ReviewMessage.ToggledFiles({ files: [0] }));
    story.send(ReviewMessage.TypedQuery({ query: 'one' }));
    story.send(ReviewMessage.ClickedClearSelection());
    story.resolve(FocusSearch, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ selection: [], query: 'one' });
  }),
);

it.effect('going to lines of a file selects them in the version that has them', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const files = review.files.map((file) => ({ ...file, status: 'D' }));

    story.resolve(ReadReview, { ...loaded, review: { ...review, files } });
    story.send(ReviewMessage.PickedFile({ index: 1, lines: [2, 5] }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({
      selected: 1,
      act: 'leave',
      line: { side: 'left', line: 2, to: 5, opens: true },
    });
  }),
);
