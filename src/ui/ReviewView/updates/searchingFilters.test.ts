import { it } from '@effect/vitest';
import { Effect } from 'effect';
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
  press,
  review,
  saveHide,
  saveMark,
  startFilter,
  startTextSearch,
} from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { ActionMenu } from '../../ActionMenu.ts';
import { FileFilter } from '../../FileFilter.ts';
import { EnterDrawn, FocusDiff, KeepFocus } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveChoices, SaveMarks, SearchText } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

it.effect('narrows by name and kind, counts the files and shows all again', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const count = HtmlLocator.role('status');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.expect(count).toHaveText('2 files');

    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'ONE' });
    scene.expect(count).toHaveText('1 of 2 files');

    scene.childEmit(FileFilter, { _tag: 'PickedKind', kind: 'Generated' });
    scene.expect(count).toHaveText('0 of 2 files · 1 hidden');
    scene.expect(Locator.text('No files match.')).toExist();
    scene.expect(HtmlLocator.role('heading', { level: 2 })).toHaveCount(0);

    const showAll = HtmlLocator.role('button', { name: 'Show all' });
    scene.expect(showAll).toHaveAttribute('data-tip', 'Show all and clear the search');
    scene.click(showAll);
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());
    scene.expect(count).toHaveText('2 files');
  }),
);

it.effect('picking a kind twice shows every file again', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, loaded);
    story.send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    expect(story.model).toMatchObject({ kinds: ['Generated'], listed: [1] });
    story.send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    expect(story.model).toMatchObject({ kinds: [], listed: [0, 1] });
  }),
);

it.effect('a picked file joins the ones a filter shows, until the filter changes', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded);
    story.send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.expectExact(FocusDiff).resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({
      kinds: ['Generated'],
      listed: [0, 1],
      selected: 0,
      act: 'visit',
      target: 0,
    });

    story.send(ReviewMessage.TypedQuery({ query: 'pnpm' }));
    expect(story.model).toMatchObject({ listed: [1] });
    story.send(ReviewMessage.TypedQuery({ query: '' }));
    expect(story.model).toMatchObject({ kinds: ['Generated'], listed: [1] });
    story.send(ReviewMessage.PickedKind({ kind: 'Docs' }));
    story.send(ReviewMessage.TypedQuery({ query: '' }));
    expect(story.model).toMatchObject({ listed: [1] });
  }),
);

it.effect('a picked file that the search leaves out clears the search', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const focused = ReviewMessage.FocusedDiff();

    story.resolve(ReadReview, loaded).send(ReviewMessage.TypedQuery({ query: 'one' }));
    story.send(ReviewMessage.PickedFile({ index: 0 })).resolve(FocusDiff, focused);
    expect(story.model).toMatchObject({ query: 'one', listed: [0] });
    story.send(ReviewMessage.PickedFile({ index: 1 })).resolve(FocusDiff, focused);
    expect(story.model).toMatchObject({ query: '', listed: [0, 1], selected: 1 });
  }),
);

it.effect('a picked file keeps a search that finds it when only its kind is left out', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.TypedQuery({ query: 'one' }));
    story.send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    expect(story.model).toMatchObject({ listed: [] });
    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ query: 'one', kinds: ['Generated'], listed: [0] });
  }),
);

it.effect('opens with the saved files hidden, at the first one that is left', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('src/a.ts');

    expect(story.model).toMatchObject({ listed: [1, 2], hidden: [0], selected: 1, target: 1 });
  }),
);

it.effect('searches the text again when a jump shows a hidden file', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('src/a.ts');

    story.send(ReviewMessage.TypedText({ text: 'retry' }));
    story.resolve(SearchText, answer('retry', []));
    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());

    story.expectExact(
      SearchText.make({ query: 'retry', files: [0, 1, 2], hidden: [], opened: [], quiet: [] }),
    );

    story.resolve(SearchText, answer('retry', []));

    // Another filter hides the file again.
    story.send(ReviewMessage.TypedQuery({ query: 'src' }));

    story.expectExact(
      SearchText.make({ query: 'retry', files: [1, 2], hidden: [0], opened: [], quiet: [] }),
    );

    story.resolve(SearchText, answer('retry', []));
  }),
);

it.effect('Only and Hide work together, and only Hide is saved', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.TypedOnly({ patterns: 'src/' }));
    expect(story.model).toMatchObject({ listed: [0, 1], hidden: [2] });

    story.send(ReviewMessage.PickedChoices({ changes: { hide: '*.test.ts' } }));
    story.expectExact(saveHide('*.test.ts'));

    story.resolve(SaveChoices, savedHide('*.test.ts'));

    expect(story.model).toMatchObject({ listed: [0], hidden: [1, 2] });

    story.send(ReviewMessage.ClickedShowAll());
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
    story.expectExact(saveHide(''));

    story.resolve(SaveChoices, savedHide(''));

    expect(story.model).toMatchObject({
      only: '',
      listed: [0, 1, 2],
      hidden: [],
      opened: [],
    });
  }),
);

it.effect('a file goes once it is viewed, and Space goes on until none is left', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    const view = (index: number, message: typeof ReviewMessage.Type) => {
      const kept = ReviewMessage.SavedMarks({ marks: [{ index, viewed: true }] });

      story.send(message).expectExact(saveMark(index, true)).resolve(SaveMarks, kept);
    };

    view(0, press(0));
    expect(story.model).toMatchObject({ listed: [1, 2], selected: 1, act: 'visit', target: 1 });

    view(1, ReviewMessage.ToggledViewed({ index: 1 }));
    expect(story.model).toMatchObject({ listed: [2], selected: 2, act: 'pick', target: 2 });

    view(2, press(2));
    expect(story.model).toMatchObject({ listed: [], hidden: [], selected: 2 });
  }),
);

it.effect('a viewed file that was picked stays, also after it is no longer viewed', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');
    const unmarked = ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: false }] });

    story.send(press(0));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    expect(story.model).toMatchObject({ listed: [1, 2] });

    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ listed: [0], selected: 0, act: 'open' });

    story.send(press(0)).resolve(SaveMarks, unmarked);
    expect(story.model).toMatchObject({ listed: [0, 1, 2], selected: 0, act: 'visit' });
  }),
);

/** Marks the first file as viewed, reads the third one and goes back to the first. */
const visitDone = Effect.gen(function* () {
  const story = yield* startFilter('');

  story.send(press(0));
  story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
  story.send(ReviewMessage.ClickedFile({ index: 2 }));
  story.send(ReviewMessage.ClickedFile({ index: 0 }));

  return story;
});

it.effect.each([
  ReviewMessage.SkippedFile({ index: 0 }),
  ReviewMessage.ClearedSelection(),
  ReviewMessage.PressedNextFile(),
  ReviewMessage.PressedPreviousFile(),
])('leaving a done file goes back to where the reader was, with %j', (message) =>
  Effect.gen(function* () {
    const story = yield* visitDone;

    expect(story.model).toMatchObject({ listed: [0], selected: 0, visiting: 0 });
    story.send(message);

    expect(story.model).toMatchObject({
      listed: [1, 2],
      selected: 2,
      viewed: [0],
      visiting: undefined,
    });
  }),
);

it.effect('a done file leaves the diff when the reader goes to another file', () =>
  Effect.gen(function* () {
    const story = yield* visitDone;

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ listed: [1, 2], selected: 1 });
  }),
);

it.effect('a done file does not come back after a selection', () =>
  Effect.gen(function* () {
    const story = yield* visitDone;

    story.send(ReviewMessage.ToggledFiles({ files: [1] }));
    expect(story.model).toMatchObject({ listed: [1, 0] });
    story.send(ReviewMessage.ClearedSelection());
    expect(story.model).toMatchObject({ listed: [1, 2], selected: 1 });
  }),
);

it.effect('the current file stays the one from Done while the diff still shows others', () =>
  Effect.gen(function* () {
    const story = yield* visitDone;

    story.send(ReviewMessage.ViewedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 0 });
  }),
);

it.effect('says that every file is hidden, and shows them again', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const none = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: hiding('*'),
    });

    scene.resolve(ReadReview, none).expectMount(ResizePanel({}));
    scene.expect(Locator.text('Every file is hidden.')).toExist();
    scene.expect(HtmlLocator.role('button', { name: 'Show 2 hidden' })).toExist();
    scene.click('Show all files');
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());

    scene.resolve(SaveChoices, savedHide(''));

    scene.expect(HtmlLocator.role('status')).toHaveText('2 files');
  }),
);

it.effect('says when nothing is left to view, and offers no files to show', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const viewed = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks: { ...marks, viewed: [0, 1] },
      choices: choices('kind'),
    });

    scene.resolve(ReadReview, viewed).expectMount(ResizePanel({}));
    scene.expect(Locator.text('Nothing left to view.')).toExist();
    scene.expect(Locator.text('Show all files')).toHaveCount(0);
  }),
);

it.effect('hides what is picked in a menu, after what is hidden already', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const some = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: hiding('docs/'),
    });

    scene.resolve(ReadReview, some).expectMount(ResizePanel({}));
    scene.childEmit(ActionMenu, '0', { _tag: 'HidFiles', pattern: '*.yaml' });

    scene.expectExact(
      SaveChoices.make({ changes: { alsoElsewhere: { [review.repository]: ['*.yaml'] } } }),
    );

    scene.resolve(
      SaveChoices,
      ReviewMessage.SavedChoices({
        changes: { alsoElsewhere: { [review.repository]: ['*.yaml'] } },
      }),
    );

    scene.expect(HtmlLocator.role('button', { name: 'Show 1 hidden' })).toExist();
  }),
);

it.effect('a search by name leaves the place to the diff, which goes back to it afterwards', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    const sequence = story.model.state === 'ready' && story.model.sequence;

    story.send(ReviewMessage.TypedQuery({ query: 'test' }));
    expect(story.model).toMatchObject({ listed: [1], sequence });
    story.send(ReviewMessage.TypedQuery({ query: '' }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2], selected: 0, sequence });
  }),
);

it.effect('hiding the current match elsewhere goes on from the file on screen', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const found = [foundLine(0, 3), foundLine(1, 4), foundLine(2, 5)];

    story.resolve(SearchText, answer('retry', found));
    story.send(ReviewMessage.ViewedFile({ index: 2 }));
    story.send(ReviewMessage.PickedChoices({ changes: { hide: 'src/a.ts' } }));

    story.resolve(SaveChoices, savedHide('src/a.ts'));

    story.resolve(SearchText, answer('retry', found.slice(1)));
    story.resolve(EnterDrawn, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ at: 1, selected: 2 });
  }),
);

it.effect('Show all keeps what is saved to hide when it hides nothing here', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('*.snap');

    story.send(ReviewMessage.TypedQuery({ query: 'src' })).send(ReviewMessage.ClickedShowAll());
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ query: '', choices: { hide: '*.snap' } });
    story.send(ReviewMessage.TypedOnly({ patterns: 'docs/' })).send(ReviewMessage.ClickedShowAll());
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ listed: [0, 1, 2], choices: { hide: '*.snap' } });
  }),
);

it.effect('a file comes back when its mark goes while viewed files are hidden', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    expect(story.model).toMatchObject({ listed: [1, 2] });
    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: false }] }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2] });
  }),
);

it.effect('Show all keeps a hidden file that was picked, and shows the rest', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('src/a.ts');

    story.send(ReviewMessage.TypedQuery({ query: 'src' }));
    story.send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.ClickedShowAll());
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());

    story.resolve(SaveChoices, savedHide(''));

    expect(story.model).toMatchObject({ listed: [0, 1, 2], hidden: [] });
  }),
);

it.effect(
  'a viewed file that the reader went to stays in the diff through searches and filters',
  () =>
    Effect.gen(function* () {
      const story = yield* startFilter('');

      story.send(ReviewMessage.ToggledViewed({ index: 0 }));
      story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));

      // A search leads to it.
      story.send(ReviewMessage.TypedQuery({ query: 'a.ts' }));
      story.send(ReviewMessage.ClickedFile({ index: 0 })).send(ReviewMessage.ClearedSearch());
      story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
      expect(story.model).toMatchObject({ listed: [0], selected: 0 });

      story.send(ReviewMessage.PickedChoices({ changes: { hide: 'docs/' } }));

      story.resolve(SaveChoices, savedHide('docs/'));

      expect(story.model).toMatchObject({ listed: [0] });

      // The filter leaves it out.
      story.send(ReviewMessage.TypedOnly({ patterns: '*.test.ts' }));
      expect(story.model).toMatchObject({ listed: [1] });
    }),
);

const typeQuery = (query: string) => ReviewMessage.TypedQuery({ query });

it.effect.each([
  { how: 'the cross in the field', queries: [''] },
  { how: 'Backspace', queries: ['a.t', 'a.', 'a', ''] },
  { how: 'a space instead', queries: [' '] },
])('a viewed file that a search led to stays after $how', ({ queries }) =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    story.send(typeQuery('a.ts')).send(ReviewMessage.ClickedFile({ index: 0 }));
    queries.forEach((query) => story.send(typeQuery(query)));
    expect(story.model).toMatchObject({ query: queries.at(-1), listed: [0], selected: 0 });
  }),
);

it.effect('a viewed file that a search led to stays after Show all', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    story.send(ReviewMessage.TypedOnly({ patterns: 'src/' })).send(typeQuery('a.ts'));
    story.send(ReviewMessage.ClickedFile({ index: 0 })).send(ReviewMessage.ClickedShowAll());
    story.resolve(KeepFocus, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ query: '', hidden: [], listed: [0], selected: 0 });
  }),
);

/** Finds the first file by name, which is viewed, and searches for all files after that. */
const searchAfterDone = Effect.gen(function* () {
  const story = yield* startFilter('');

  story.send(ReviewMessage.ToggledViewed({ index: 0 }));
  story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
  story.send(typeQuery('a.ts')).send(ReviewMessage.ClickedFile({ index: 0 }));

  return story.send(typeQuery('')).send(typeQuery('s'));
});

it.effect.each([ReviewMessage.ClickedFile({ index: 2 }), ReviewMessage.PressedPreviousFile()])(
  'a later search does not go back to a viewed file after %j',
  (message) =>
    Effect.gen(function* () {
      const story = yield* searchAfterDone;

      story.send(message).send(typeQuery(''));
      expect(story.model).toMatchObject({ listed: [1, 2], selected: 2 });
    }),
);

it.effect('a later search does not go back to a viewed file after a mark in another one', () =>
  Effect.gen(function* () {
    const story = yield* searchAfterDone;
    const saved = ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] });

    story.send(ReviewMessage.ViewedFile({ index: 1 })).send(press(1));
    story.resolve(SaveMarks, saved).send(typeQuery(''));
    expect(story.model).toMatchObject({ listed: [2], selected: 2 });
  }),
);

it.effect('a later search does not go back to a viewed file after a selection in it', () =>
  Effect.gen(function* () {
    const story = yield* searchAfterDone;

    story.send(ReviewMessage.ToggledFiles({ files: [1] })).send(typeQuery(''));
    story.send(ReviewMessage.ClearedSelection());
    expect(story.model).toMatchObject({ listed: [1, 2], selected: 1 });
  }),
);

it.effect('a search in a review that is all viewed leaves nothing in the diff', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, { ...loaded, marks: { ...marks, viewed: [0, 1] } });
    story.send(typeQuery('one'));
    expect(story.model).toMatchObject({ listed: [0], selected: 0 });
    story.send(typeQuery(''));
    expect(story.model).toMatchObject({ listed: [] });
  }),
);

it.effect('a picked file that the filter leaves out stays after the search is emptied', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.PickedKind({ kind: 'Generated' }));
    story.send(typeQuery('one')).send(ReviewMessage.PickedFile({ index: 0 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff()).send(typeQuery(''));
    expect(story.model).toMatchObject({ query: '', listed: [0, 1], selected: 0 });
  }),
);

it.effect('a viewed file that only matches a search leaves the diff with it', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    story.send(ReviewMessage.TypedQuery({ query: 'src' }));
    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(ReviewMessage.ClearedSearch());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ listed: [1, 2], matching: [1, 2, 0] });
  }),
);

it.effect('a viewed file that a search by name only showed leaves the diff with it', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    story.send(ReviewMessage.TypedQuery({ query: 'a.ts' }));
    story.send(ReviewMessage.ViewedFile({ index: 0 })).send(ReviewMessage.ClearedSearch());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ listed: [1, 2] });
  }),
);

it.effect('a step between changes does not count as going to the file with that number', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 1 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    story.send(ReviewMessage.PressedNextChange());
    story.send(ReviewMessage.TypedQuery({ query: 'test' }));
    story.send(ReviewMessage.ViewedFile({ index: 1 })).send(ReviewMessage.ClearedSearch());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ listed: [0, 2] });
  }),
);

it.effect('a viewed file that the reader went to in a search stays after a step in it', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    story.send(ReviewMessage.TypedQuery({ query: 'a.ts' }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.PressedNextChange()).send(ReviewMessage.ClearedSearch());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ listed: [0], selected: 0 });
  }),
);

it.effect('a search that led elsewhere gives the current file back to a done one', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.ToggledViewed({ index: 0 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.send(ReviewMessage.TypedQuery({ query: 'test' }));
    story.send(ReviewMessage.ViewedFile({ index: 1 }));
    expect(story.model).toMatchObject({ listed: [1], selected: 1 });
    story.send(ReviewMessage.TypedQuery({ query: '' }));
    expect(story.model).toMatchObject({ listed: [0], selected: 0 });
  }),
);

it.effect('a cleared file that the reader went to stays in the diff through searches', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('guide.md');

    story.send(ReviewMessage.PickedClear());
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
    story.send(ReviewMessage.TypedQuery({ query: 'a.ts' }));
    story.send(ReviewMessage.ClickedFile({ index: 0 })).send(ReviewMessage.ClearedSearch());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ listed: [0], selected: 0 });

    story.send(ReviewMessage.TypedOnly({ patterns: 'src/' }));
    expect(story.model).toMatchObject({ listed: [0] });
  }),
);
