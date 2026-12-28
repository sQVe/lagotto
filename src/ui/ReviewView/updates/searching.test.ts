import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  answer,
  savedHide,
  foundLine,
  hiding,
  marks,
  pick,
  review,
  saved,
  saveHide,
  spaced,
  spacedReview,
  startFilter,
  startTextSearch,
} from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { RowKeys } from '../../../kit/keyboard/rowKeys.ts';
import { DividePanes, PaneKeys } from '../../beside/paneKeys.ts';
import { CommandMenu } from '../../CommandMenu/CommandMenu.ts';
import { ColorCode } from '../../DiffView/codeColors.ts';
import {
  EnterBeside,
  EnterDrawn,
  EnterSearch,
  FocusDiff,
  GoOnFromSearch,
  KeepFocus,
  ReadSelected,
} from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveChoices, SaveMarks, SearchText } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

it.effect('code that opens is searched too, and the reader stays where they are', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const shownLines = [[1, 20]] as const;
    const opened = [{ index: 0, lines: shownLines }];

    story.resolve(SearchText, answer('retry', [foundLine(0, 30, 2), foundLine(2, 5)]));
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    story.send(ReviewMessage.ToggledMatches({ file: 2 }));

    const before = story.model.state === 'ready' && story.model.sequence;

    story.send(
      ReviewMessage.ChangedShown({
        files: [{ index: 0, shown: 'part', view: null, opened: shownLines }],
      }),
    );

    story.expectExact(
      SearchText.make({ query: 'retry', files: [0, 1, 2], hidden: [], opened, quiet: [] }),
    );

    const { places: _, ...line } = foundLine(0, 7);
    const hidden = { ...line, kind: 'unchanged' as const };
    const lines = [hidden, foundLine(0, 30, 2), foundLine(1, 1), foundLine(2, 5)];

    story.resolve(
      SearchText,
      ReviewMessage.FoundText({ query: 'retry', found: { lines, more: false, hidden: 0 } }),
    );

    expect(story.model).toMatchObject({ at: 2, openMatches: [0, 1], sequence: before });

    // The limit left room for only one of the two matches in the line.
    story.send(
      ReviewMessage.ChangedShown({
        files: [{ index: 0, shown: 'part', view: null, opened: [[1, 25]] }],
      }),
    );

    story.resolve(SearchText, answer('retry', [foundLine(0, 6), foundLine(0, 30)], true));
    expect(story.model).toMatchObject({ at: 0, sequence: before });

    story.send(
      ReviewMessage.ChangedShown({ files: [{ index: 0, shown: 'part', view: null, opened: [] }] }),
    );

    story.resolve(SearchText, answer('retry', [foundLine(0, 31), foundLine(2, 5)]));
    expect(story.model).toMatchObject({ at: 0, opened: [], sequence: before });
  }),
);

it.effect('an answer to an earlier text changes nothing', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('ret', [foundLine(2, 5)]));
    expect(story.model).toMatchObject({ found: undefined, listed: [0, 1, 2] });
  }),
);

it.effect('Enter waits for the answer to what is typed now', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(2, 5)]));
    story.send(ReviewMessage.TypedText({ text: 'other' }));
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ at: 0, selected: 0 });

    story.resolve(SearchText, ReviewMessage.FailedSearch({ query: 'other', message: 'Gone' }));
    expect(story.model).toMatchObject({ found: undefined, listed: [0, 1, 2] });
  }),
);

it.effect('changing the kinds or the order searches again', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', []));
    story.send(ReviewMessage.PickedChoices({ changes: { grouping: 'folder' } }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { grouping: 'folder' } }));

    story.expectExact(
      SearchText.make({ query: 'retry', files: [2, 1, 0], hidden: [], opened: [], quiet: [] }),
    );

    story.resolve(SearchText, answer('retry', []));

    story.send(ReviewMessage.PickedKind({ kind: 'Docs' }));

    story.expectExact(
      SearchText.make({ query: 'retry', files: [], hidden: [2, 1, 0], opened: [], quiet: [] }),
    );

    story.resolve(SearchText, answer('retry', []));
  }),
);

it.effect('stays in the file on screen when the file of the current match has none left', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(1, 4), foundLine(2, 5)]));
    story.send(ReviewMessage.ViewedFile({ index: 2 }));

    const before = story.model.state === 'ready' && story.model.sequence;

    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    // The places are in the diff that went away, so a step waits for the new ones.
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ at: 0, sequence: before });

    story.resolve(SearchText, answer('retry', [foundLine(1, 4), foundLine(2, 5)]));
    expect(story.model).toMatchObject({ at: 1, selected: 2, sequence: before });

    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ at: 1, target: 2, act: 'leaveForMatch' });
  }),
);

it.effect('searches the diff that is drawn, for all files or for one', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const searches = (quiet: readonly number[]) => {
      story.expectExact(
        SearchText.make({ query: 'retry', files: [0], hidden: [], opened: [], quiet }),
      );

      story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    };

    story.resolve(ReadReview, spacedReview);
    story.send(ReviewMessage.TypedText({ text: 'retry' }));
    searches([0]);

    const before = story.model.state === 'ready' && story.model.sequence;

    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    searches([]);
    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    searches([0]);

    story.send(pick({ hideWhitespace: false }));
    story.resolve(SaveChoices, saved({ hideWhitespace: false }));
    searches([]);
    expect(story.model).toMatchObject({ sequence: before });
  }),
);

it.effect('searches a file that lagotto.json hides in the diff that it would draw', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const hidden = { ...spaced, lagottoFile: { hide: ['*'] } };

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...spacedReview, review: hidden }));
    story.send(ReviewMessage.TypedText({ text: 'retry' }));

    story.expectExact(
      SearchText.make({ query: 'retry', files: [], hidden: [0], opened: [], quiet: [0] }),
    );

    story.resolve(SearchText, answer('retry', []));
  }),
);

it.effect('says when a search fails, until the next one works', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, ReviewMessage.FailedSearch({ query: 'retry', message: 'Gone' }));
    expect(story.model).toMatchObject({ searchProblem: 'Gone' });
    story.send(ReviewMessage.TypedText({ text: 'retr' }));
    story.resolve(SearchText, answer('retr', []));
    expect(story.model).toMatchObject({ searchProblem: undefined });
  }),
);

it.effect('Ctrl+F opens the search with what is selected, and closes it from its field', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const moved = ReviewMessage.MovedFocus();

    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    story.send(ReviewMessage.RequestedSearch({ closes: true, returns: false }));

    story.resolve(
      ReadSelected,
      ReviewMessage.PressedSearch({ again: false, selected: '', returns: false }),
    );

    story.resolve(EnterSearch, moved);
    expect(story.model).toMatchObject({ text: 'retry', beside: { open: true } });

    story.send(ReviewMessage.PressedSearch({ again: false, selected: 'fetch', returns: false }));
    story.resolve(EnterSearch, moved).resolve(SearchText, answer('fetch', []));
    expect(story.model).toMatchObject({ text: 'fetch', beside: { place: { kind: 'search' } } });

    story.send(ReviewMessage.PressedSearch({ again: true, selected: '', returns: false }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ text: 'fetch', beside: { open: false } });
  }),
);

const slash = ReviewMessage.PressedSearch({ again: false, selected: '', returns: true });

it.effect('after / and Enter the reader is in the diff, at the match', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(2, 5)]));
    story.send(ReviewMessage.RequestedSearch({ closes: false, returns: true }));
    story.expectExact(ReadSelected.make({ closes: false, returns: true }));
    story.resolve(ReadSelected, slash).resolve(EnterSearch, ReviewMessage.MovedFocus());
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    story.expectExact(FocusDiff.make({})).resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({
      selected: 0,
      atMatch: true,
      act: 'leaveForMatch',
      beside: { open: true },
    });

    // Back in the field by hand, Enter goes on from match to match.
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ selected: 2 });
  }),
);

/** Presses / and then Enter, before there is an answer. */
const startEarly = (back: boolean) =>
  Effect.map(startTextSearch('retry'), (story) => {
    story.keepPending(SearchText).send(slash).resolve(EnterSearch, ReviewMessage.MovedFocus());
    story.send(ReviewMessage.SteppedMatch({ back }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());

    return story;
  });

it.effect.each([
  [false, 0],
  [true, 2],
] as const)('after / Enter can come before the answer, with Shift %s', ([back, file]) =>
  Effect.gen(function* () {
    const story = yield* startEarly(back);

    expect(story.model).toMatchObject({ atMatch: false });
    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(2, 5)]));
    story.expectExact(GoOnFromSearch.make({ back, found: true }));
    story.resolve(GoOnFromSearch, ReviewMessage.SteppedMatch({ back }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ selected: file, atMatch: true, returns: false });
  }),
);

it.effect('after / a search that finds nothing asks for the field again', () =>
  Effect.gen(function* () {
    const story = yield* startEarly(false);
    const moved = ReviewMessage.MovedFocus();

    story.resolve(SearchText, answer('retry', []));
    story.expectExact(GoOnFromSearch.make({ back: false, found: false }));
    story.resolve(GoOnFromSearch, moved);
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ atMatch: false, sequence: 0, returns: true });
  }),
);

it.effect('Enter stays in the field once the area was closed and opened again without /', () =>
  Effect.gen(function* () {
    const story = yield* startEarly(false);
    const moved = ReviewMessage.MovedFocus();

    story.resolve(SearchText, answer('retry', []));
    story.resolve(GoOnFromSearch, moved);
    story.send(ReviewMessage.PressedBeside()).resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({ returns: false });
  }),
);

it.effect('an early Enter no longer counts once the search was closed and opened again', () =>
  Effect.gen(function* () {
    const story = yield* startEarly(false);

    story.send(ReviewMessage.PressedBeside());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.PressedBeside());
    story.resolve(EnterBeside, ReviewMessage.MovedFocus());
    story.resolve(SearchText, answer('retry', [foundLine(2, 5)]));
    expect(story.model).toMatchObject({ atMatch: false, selected: 0 });
  }),
);

it.effect('an early Enter no longer counts once the reader moved the diff or typed on', () =>
  Effect.gen(function* () {
    const moved = yield* startEarly(false);

    moved.send(ReviewMessage.PressedNextChange());
    moved.resolve(SearchText, answer('retry', [foundLine(2, 5)]));
    expect(moved.model).toMatchObject({ atMatch: false, selected: 0 });

    const typed = yield* startEarly(false);

    typed.send(ReviewMessage.TypedText({ text: 'retry()' }));
    typed.resolve(SearchText, answer('retry()', [foundLine(2, 5)]));
    expect(typed.model).toMatchObject({ atMatch: false, selected: 0 });
  }),
);

it.effect('after a failed search, / and Enter ask again', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, ReviewMessage.FailedSearch({ query: 'retry', message: 'Gone' }));
    story.send(ReviewMessage.ClosedSearchProblem());
    story.send(slash).resolve(EnterSearch, ReviewMessage.MovedFocus());
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.resolve(SearchText, answer('retry', [foundLine(2, 5)]));
    story.expectExact(GoOnFromSearch.make({ back: false, found: true }));
    story.resolve(GoOnFromSearch, ReviewMessage.MovedFocus());
  }),
);

it.effect('after Ctrl+F the reader stays in the field, also after an earlier /', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const moved = ReviewMessage.MovedFocus();

    story.resolve(SearchText, answer('retry', [foundLine(2, 5)]));
    story.send(slash).resolve(EnterSearch, moved);
    story.send(ReviewMessage.PressedSearch({ again: false, selected: '', returns: false }));
    story.resolve(EnterSearch, moved);
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ selected: 2, atMatch: true });
  }),
);

it.effect('a search for another word in a closed area has nothing behind it', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const moved = ReviewMessage.MovedFocus();

    const search = (selected: string) =>
      story
        .send(ReviewMessage.PressedSearch({ again: false, selected, returns: false }))
        .resolve(EnterSearch, moved);

    const close = () =>
      story
        .send(ReviewMessage.PressedSearch({ again: true, selected: '', returns: false }))
        .resolve(FocusDiff, ReviewMessage.FocusedDiff());

    story.resolve(SearchText, answer('retry', []));
    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    search('');
    close();
    search('retry');
    expect(story.model).toMatchObject({ beside: { back: [{ kind: 'comments' }] } });

    close();
    search('fetch').resolve(SearchText, answer('fetch', []));
    expect(story.model).toMatchObject({ beside: { place: { kind: 'search' }, back: [] } });
  }),
);

it.effect('typing moves nothing and hides no file, and one step back undoes every match', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.send(ReviewMessage.ViewedFile({ index: 1 }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3, 2), foundLine(2, 5)]));

    expect(story.model).toMatchObject({
      listed: [0, 1, 2],
      selected: 1,
      sequence: 0,
      at: 2,
      atMatch: false,
    });

    const steps = [false, false, false, true].map((back) => {
      story.send(ReviewMessage.SteppedMatch({ back }));

      const { model } = story;

      return model.state === 'ready' && [model.at, model.selected, model.act];
    });

    expect(steps).toEqual([
      [2, 2, 'leaveForMatch'],
      [0, 0, 'match'],
      [1, 0, 'match'],
      [0, 0, 'match'],
    ]);

    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: 1, act: 'return', beside: { back: [] } });
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ at: 0, act: 'leaveForMatch' });
  }),
);

it.effect('a click goes to a match in a file that is done, and then to one that is not', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const marked = ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] });
    const found = [foundLine(1, 5), foundLine(0, 3)];

    story.resolve(SearchText, answer('retry', found));
    story.send(ReviewMessage.ToggledViewed({ index: 0 })).resolve(SaveMarks, marked);
    story.resolve(SearchText, answer('retry', found));
    story.send(ReviewMessage.ClickedMatch({ row: 1 }));
    expect(story.model).toMatchObject({ listed: [0], selected: 0, atMatch: true });
    story.send(ReviewMessage.ClickedMatch({ row: 0 }));
    expect(story.model).toMatchObject({ listed: [1, 2], selected: 1 });
  }),
);

it.effect('Enter in the file field searches the text again when that ends the selection', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const all = { query: 'retry', files: [0, 1, 2], hidden: [], opened: [], quiet: [] };

    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    story.send(ReviewMessage.PickedOnly({ index: 0 }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    story.send(ReviewMessage.TypedQuery({ query: 'guide' })).send(ReviewMessage.PressedEnter());
    story.expectExact(SearchText.make(all));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
  }),
);

it.effect('a match opens its closed file, and typing does not', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.send(ReviewMessage.ChangedClosed({ closed: [0] }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    expect(story.model).toMatchObject({ act: 'visit', sequence: 0 });

    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ act: 'leaveForMatch', target: 0, openMatches: [0] });
  }),
);

it.effect('Show all keeps the text search, and searches the hidden files too', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('src/');

    story.send(ReviewMessage.TypedText({ text: 'retry' }));
    story.resolve(SearchText, answer('retry', []));
    story.send(ReviewMessage.ClickedShowAll()).resolve(KeepFocus, ReviewMessage.MovedFocus());

    story.expectExact(
      SearchText.make({ query: 'retry', files: [0, 1, 2], hidden: [], opened: [], quiet: [] }),
      saveHide(''),
    );

    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));

    story.resolve(SaveChoices, savedHide(''));

    expect(story.model).toMatchObject({ text: 'retry', found: { lines: [{ file: 0 }] } });
  }),
);

it.effect('one letter searches nothing, and takes away what was found', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    story.send(ReviewMessage.TypedText({ text: 'r' })).expectNone();
    expect(story.model).toMatchObject({ text: 'r', found: undefined });
  }),
);

it.effect.each([
  { selected: [], hidden: 1 },
  { selected: [0, 1], hidden: 0 },
])(
  'goes on among the matches when one of their files is hidden, with $selected selected',
  ({ selected, hidden }) =>
    Effect.gen(function* () {
      const story = yield* startFilter('');
      const changes = { hideAlso: ['src/a.ts'] };

      story.send(ReviewMessage.ToggledFiles({ files: selected }));
      story.send(ReviewMessage.TypedText({ text: 'retry' }));
      story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(1, 8)]));
      story.send(pick(changes)).resolve(SaveChoices, saved(changes));

      story.resolve(
        SearchText,
        ReviewMessage.FoundText({
          query: 'retry',
          found: { lines: [foundLine(1, 8)], more: false, hidden },
        }),
      );

      story.expectExact(EnterDrawn.make({})).resolve(EnterDrawn, ReviewMessage.MovedFocus());
    }),
);

it.effect('shows the matches beside the diff, and says how many there are', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const status = Locator.className('textStatus');
    const second = HtmlLocator.role('button', { name: 'Line 8, added: call retry();' });

    const some = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: hiding('docs/'),
    });

    scene.resolve(ReadReview, some).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedHotkey', id: 'search' });

    scene.resolve(
      ReadSelected,
      ReviewMessage.PressedSearch({ again: false, selected: 'retry', returns: false }),
    );

    scene.resolve(EnterSearch, ReviewMessage.MovedFocus());
    scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 2 }));

    const lines = [foundLine(0, 3), foundLine(1, 8, 12)];

    scene.resolve(
      SearchText,
      ReviewMessage.FoundText({ query: 'retry', found: { lines, more: false, hidden: 1 } }),
    );

    scene.expectMount(RowKeys({ current: 0 }));
    scene.expect(status).toHaveText('13 matches in 2 of 2 files · Also in 1 hidden');
    scene.expect(second).toHaveCount(0);
    scene.expectMount(ColorCode({ path: 'one.ts', excerpt: ['call ', 'retry', '();'], from: 0 }));
    scene.click(HtmlLocator.role('button', { name: 'pnpm-lock.yaml, 12 matches' }));

    scene.expectMount(
      ColorCode({ path: 'pnpm-lock.yaml', excerpt: ['call ', 'retry', '();'], from: 0 }),
    );

    scene.click(second);
    scene.expect(status).toHaveText('2 of 13 matches in 2 of 2 files · Also in 1 hidden');
    scene.expect(second).toHaveAttribute('aria-current', 'true');
  }),
);

it.effect('filtering while whitespace switches searches hidden files as they are drawn', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const searches = (where: { files: number[]; hidden: number[]; quiet: number[] }) =>
      story.expectExact(SearchText.make({ query: 'retry', opened: [], ...where }));

    story.resolve(ReadReview, spacedReview);
    story.send(ReviewMessage.TypedText({ text: 'retry' }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(0, 5)]));
    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    searches({ files: [0], hidden: [], quiet: [] });

    story.send(ReviewMessage.TypedOnly({ patterns: 'one.ts' }));
    story.send(ReviewMessage.SteppedMatch({ back: false }));
    expect(story.model).toMatchObject({ at: 0, found: { outdated: true } });
    story.resolve(SearchText, answer('retry', [foundLine(0, 4)]));
    expect(story.model).toMatchObject({ listed: [0], found: { lines: [{ line: 4 }] } });
    expect(story.model).not.toHaveProperty('found.outdated');

    story.send(ReviewMessage.TypedOnly({ patterns: 'docs/' }));
    searches({ files: [], hidden: [0], quiet: [] });
    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    searches({ files: [], hidden: [0], quiet: [0] });
    story.resolve(SearchText, answer('retry', []));
    story.resolve(EnterDrawn, ReviewMessage.MovedFocus());
  }),
);
