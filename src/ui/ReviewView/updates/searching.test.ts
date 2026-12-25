import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  answer,
  foundLine,
  hiding,
  loaded,
  marks,
  pick,
  review,
  saved,
  saveHide,
  spaced,
  spacedReview,
  startTextSearch,
} from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { RowKeys } from '../../../kit/keyboard/rowKeys.ts';
import { CommandMenu } from '../../CommandMenu/CommandMenu.ts';
import { FileFilter } from '../../FileFilter.ts';
import { EnterSearch, FocusDiff, KeepFocus, ReadSelected } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadReview, SaveChoices, SearchText } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

it.effect('a text search lists the files that hold a match, and starts at the current one', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.expectExact(
      SearchText.make({ query: 'retry', files: [0, 1, 2], hidden: [], opened: [], quiet: [] }),
    );

    expect(story.model).toMatchObject({ mode: 'text', listed: [0, 1, 2], found: undefined });

    story.send(ReviewMessage.ViewedFile({ index: 1 }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3, 2), foundLine(2, 5)]));

    expect(story.model).toMatchObject({ listed: [0, 2], at: 2, selected: 2, openMatches: [0, 2] });
    expect(story.model).toMatchObject({ act: 'match', target: 2 });
  }),
);

it.effect('typing leaves a closed file closed, and Enter opens it', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.send(ReviewMessage.ChangedClosed({ closed: [0] }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    expect(story.model).toMatchObject({ act: 'visit', target: 0, openMatches: [] });

    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ act: 'match', target: 0, openMatches: [0] });
  }),
);

it.effect('Enter goes through the matches, round and round', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', [foundLine(0, 3, 2), foundLine(2, 5)]));

    const steps = [false, false, false, true].map((back) => {
      story.send(ReviewMessage.PressedEnter({ back }));

      return story.model.state === 'ready' && [story.model.at, story.model.selected];
    });

    expect(steps).toEqual([
      [1, 0],
      [2, 2],
      [0, 0],
      [2, 2],
    ]);
  }),
);

it.effect('code that opens is searched too, and the reader stays where they are', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const shownLines = [[1, 20]] as const;
    const opened = [{ index: 0, lines: shownLines }];

    story.resolve(SearchText, answer('retry', [foundLine(0, 30, 2), foundLine(2, 5)]));
    story.send(ReviewMessage.PressedEnter({ back: false }));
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
    story.send(ReviewMessage.TypedQuery({ query: 'other' }));
    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ at: 0, selected: 0 });

    story.resolve(SearchText, ReviewMessage.FailedSearch({ query: 'other', message: 'Gone' }));
    expect(story.model).toMatchObject({ found: undefined, listed: [0, 1, 2] });
  }),
);

it.effect('Enter shows the current match first when its file is closed', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.send(ReviewMessage.ChangedClosed({ closed: [0] }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(2, 5)]));
    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ at: 0, act: 'match', target: 0 });
    // Only the file of the match counts, and not a closed one that the reader scrolled to.
    story.send(ReviewMessage.ChangedClosed({ closed: [2] }));
    story.send(ReviewMessage.ViewedFile({ index: 2 }));
    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ at: 1, act: 'match', target: 2 });
  }),
);

it.effect('going to a file that the filter hides ends a text search that still runs', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', []));
    story.send(ReviewMessage.PickedKind({ kind: 'Docs' }));
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    story.resolve(SearchText, answer('retry', []));
    expect(story.model).toMatchObject({ query: '', act: 'visit', target: 0 });
    expect(story.model).toHaveProperty('listed', expect.arrayContaining([0]));
  }),
);

it.effect('a text search that fails after a switch to names says nothing', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.send(ReviewMessage.PickedMode({ mode: 'name' }));
    story.resolve(SearchText, ReviewMessage.FailedSearch({ query: 'retry', message: 'Gone' }));
    expect(story.model).toMatchObject({ searchProblem: undefined });
  }),
);

it.effect('one letter searches no text, and says so by listing every file', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('r');

    expect(story.model).toMatchObject({ found: undefined, listed: [0, 1, 2] });
  }),
);

it.effect('the hotkey in the field switches what it searches and keeps the text', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('guide');

    story.resolve(SearchText, answer('guide', []));
    expect(story.model).toMatchObject({ listed: [] });

    story.send(ReviewMessage.PressedSearch({ again: true }));
    expect(story.model).toMatchObject({ mode: 'name', query: 'guide', listed: [2] });

    story.send(ReviewMessage.PressedSearch({ again: false }));
    expect(story.model).toMatchObject({ mode: 'name', query: 'guide' });
    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ act: 'visit', target: 2, query: 'guide', listed: [2] });
  }),
);

it.effect('searches for the text that is selected in the diff, in place of an earlier search', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('guide');

    story.resolve(SearchText, answer('guide', []));
    story.send(ReviewMessage.PickedMode({ mode: 'name' }));
    story.send(ReviewMessage.PressedSearch({ again: false, selected: 'retry' }));

    story.expectExact(
      SearchText.make({ query: 'retry', files: [0, 1, 2], hidden: [], opened: [], quiet: [] }),
    );

    story.resolve(SearchText, answer('retry', []));
    expect(story.model).toMatchObject({ mode: 'text', query: 'retry' });
  }),
);

it.effect('the command menu asks for the search', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedHotkey', id: 'search' });
    scene.expectExact(ReadSelected);
    scene.resolve(ReadSelected, ReviewMessage.PressedSearch({ again: false, outside: true }));
    scene.expectExact(EnterSearch).resolve(EnterSearch, ReviewMessage.MovedFocus());
  }),
);

it.effect('a search from the command menu does what the hotkey does, and goes to the field', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('guide');

    story.resolve(SearchText, answer('guide', []));
    story.send(ReviewMessage.RequestedSearch());

    story
      .expectExact(ReadSelected)
      .resolve(
        ReadSelected,
        ReviewMessage.PressedSearch({ again: false, selected: 'retry', outside: true }),
      );

    story.resolve(SearchText, answer('retry', []));
    story.expectExact(EnterSearch).resolve(EnterSearch, ReviewMessage.MovedFocus());
    expect(story.model).toMatchObject({ mode: 'text', query: 'retry' });
  }),
);

it.effect('clearing the search lists every file and goes to the diff', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, answer('retry', [foundLine(2, 5)]));
    story.send(ReviewMessage.ClearedSearch());
    story.expectExact(FocusDiff).resolve(FocusDiff, ReviewMessage.FocusedDiff());

    expect(story.model).toMatchObject({
      query: '',
      mode: 'text',
      found: undefined,
      listed: [0, 1, 2],
      selected: 2,
    });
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
    // The places are in the diff that went away, so a press waits for the new ones.
    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ at: 0, sequence: before });

    story.resolve(SearchText, answer('retry', [foundLine(1, 4), foundLine(2, 5)]));
    expect(story.model).toMatchObject({ at: 1, selected: 2, sequence: before });

    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ at: 0, target: 1, act: 'match' });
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
    story.send(ReviewMessage.PickedMode({ mode: 'text' }));
    story.send(ReviewMessage.TypedQuery({ query: 'retry' }));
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
    story.send(ReviewMessage.PickedMode({ mode: 'text' }));
    story.send(ReviewMessage.TypedQuery({ query: 'retry' }));

    story.expectExact(
      SearchText.make({ query: 'retry', files: [], hidden: [0], opened: [], quiet: [0] }),
    );

    story.resolve(SearchText, answer('retry', []));
  }),
);

it.effect('shows the matches below their files, and says where the reader is', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const status = HtmlLocator.role('status');
    const found = [foundLine(0, 3), foundLine(1, 8, 12)];

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(FileFilter, { _tag: 'PickedMode', mode: 'text' });
    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'retry' });
    scene.resolve(SearchText, answer('retry', found));
    scene.expectMount(RowKeys({ current: 0 }));
    scene.expect(status).toHaveText('1 of 13 matches in 2 of 2 files');

    const second = HtmlLocator.role('button', { name: 'Line 8, added: call retry();' });

    scene.expect(second).toHaveCount(0);
    scene.click(HtmlLocator.role('button', { name: 'pnpm-lock.yaml, 12 matches' }));
    scene.click(second);
    scene.expect(status).toHaveText('2 of 13 matches in 2 of 2 files');
    scene.expect(second).toHaveAttribute('aria-current', 'true');
  }),
);

it.effect('says when nothing matches, and offers to clear the search', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(FileFilter, { _tag: 'PickedMode', mode: 'text' });
    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'absent' });
    scene.resolve(SearchText, answer('absent', []));
    scene.expectMount(RowKeys({ current: 0 }));
    scene.expect(HtmlLocator.role('status')).toHaveText('No matches');
    scene.click('Clear search').resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.expect(HtmlLocator.role('status')).toHaveText('2 files');
  }),
);

it.effect('says when a search fails, until the next one works', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');

    story.resolve(SearchText, ReviewMessage.FailedSearch({ query: 'retry', message: 'Gone' }));
    expect(story.model).toMatchObject({ searchProblem: 'Gone' });
    story.send(ReviewMessage.TypedQuery({ query: 'retr' }));
    story.resolve(SearchText, answer('retr', []));
    expect(story.model).toMatchObject({ searchProblem: undefined });
  }),
);

it.effect('a text search says that files are hidden when none of them match', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const some = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: hiding('*.yaml'),
    });

    scene.resolve(ReadReview, some).expectMount(ResizePanel({}));
    scene.childEmit(FileFilter, { _tag: 'PickedMode', mode: 'text' });
    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'retry' });
    scene.resolve(SearchText, answer('retry', [])).expectMount(RowKeys({ current: 0 }));
    scene.expect(HtmlLocator.role('status')).toHaveText('No matches · 1 hidden');
  }),
);

it.effect('a text search says how many hidden files match, and Show all keeps the search', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const some = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: hiding('*.yaml'),
    });

    const lines = [foundLine(0, 3)];

    scene.resolve(ReadReview, some).expectMount(ResizePanel({}));
    scene.childEmit(FileFilter, { _tag: 'PickedMode', mode: 'text' });
    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'retry' });

    scene.expectExact(
      SearchText.make({ query: 'retry', files: [0], hidden: [1], opened: [], quiet: [] }),
    );

    scene.resolve(
      SearchText,
      ReviewMessage.FoundText({ query: 'retry', found: { lines, more: false, hidden: 1 } }),
    );

    scene.expectMount(RowKeys({ current: 0 }));

    scene
      .expect(HtmlLocator.role('status'))
      .toHaveText('1 of 1 match in 1 of 2 files · Also in 1 hidden file');

    scene.click(HtmlLocator.role('button', { name: 'Show all' }));
    scene.resolve(KeepFocus, ReviewMessage.MovedFocus());

    scene.expectExact(
      SearchText.make({ query: 'retry', files: [0, 1], hidden: [], opened: [], quiet: [] }),
      saveHide(''),
    );

    scene.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(1, 8)]));
    scene.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: '' } }));
    scene.expect(HtmlLocator.role('status')).toHaveText('1 of 2 matches in 2 of 2 files');
  }),
);

it.effect('filtering while whitespace switches searches hidden files as they are drawn', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const searches = (where: { files: number[]; hidden: number[]; quiet: number[] }) =>
      story.expectExact(SearchText.make({ query: 'retry', opened: [], ...where }));

    story.resolve(ReadReview, spacedReview);
    story.send(ReviewMessage.PickedMode({ mode: 'text' }));
    story.send(ReviewMessage.TypedQuery({ query: 'retry' }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(0, 5)]));
    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    searches({ files: [0], hidden: [], quiet: [] });

    story.send(ReviewMessage.TypedOnly({ patterns: 'one.ts' }));
    story.send(ReviewMessage.PressedEnter({ back: false }));
    expect(story.model).toMatchObject({ at: 0, found: { outdated: true } });
    story.resolve(SearchText, answer('retry', [foundLine(0, 4)]));
    expect(story.model).toMatchObject({ listed: [0], found: { lines: [{ line: 4 }] } });
    expect(story.model).not.toHaveProperty('found.outdated');

    story.send(ReviewMessage.TypedOnly({ patterns: 'docs/' }));
    searches({ files: [], hidden: [0], quiet: [] });
    story.send(ReviewMessage.ToggledWhitespace({ index: 0 }));
    searches({ files: [], hidden: [0], quiet: [0] });
    story.resolve(SearchText, answer('retry', []));
  }),
);

it.effect(
  'filtering during a text search keeps the current match, and leaves the reader there',
  () =>
    Effect.gen(function* () {
      const story = yield* startTextSearch('retry');

      story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(2, 5)]));
      story.send(ReviewMessage.PressedEnter({ back: false }));
      expect(story.model).toMatchObject({ at: 1, selected: 2 });

      const { sequence } = story.model as { sequence: number };

      story.send(ReviewMessage.TypedOnly({ patterns: 'docs/' }));
      story.resolve(SearchText, answer('retry', [foundLine(2, 5)]));
      expect(story.model).toMatchObject({ at: 0, selected: 2, sequence });
    }),
);

it.effect(
  'hiding other files goes nowhere, and hiding the current match goes to the next one',
  () =>
    Effect.gen(function* () {
      const story = yield* startTextSearch('retry');

      story.resolve(SearchText, answer('retry', [foundLine(0, 3, 3), foundLine(2, 5)]));
      story.send(ReviewMessage.PressedEnter({ back: false }));
      story.send(ReviewMessage.PressedEnter({ back: false }));
      expect(story.model).toMatchObject({ at: 2, selected: 0 });

      const spot = {
        selected: 0,
        sequence: story.model.state === 'ready' && story.model.sequence,
      };

      story.send(ReviewMessage.TypedOnly({ patterns: 'src/' }));
      story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
      expect(story.model).toMatchObject({ at: 0, ...spot });

      story.send(ReviewMessage.TypedOnly({ patterns: 'docs/' }));
      story.resolve(SearchText, answer('retry', [foundLine(2, 5)]));
      expect(story.model).toMatchObject({ at: 0, listed: [2], selected: 2, act: 'match' });
    }),
);
