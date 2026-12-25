import { it } from '@effect/vitest';
import { Effect, Schema } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlScene, HtmlLocator } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import type { ChoiceChanges } from '../core/choices/choices.ts';
import { linesFrom } from '../core/lineRanges.ts';
import type { Marks, Review } from '../core/review.ts';
import { ResizePanel } from '../kit/controls/resizer.ts';
import { FileTree } from '../kit/FileTree/FileTree.ts';
import { RowKeys } from '../kit/keyboard/rowKeys.ts';
import { ActionMenu } from './ActionMenu.ts';
import { CommandMenu } from './CommandMenu/CommandMenu.ts';
import { commands, hotkey } from './commands.ts';
import { DiffView } from './DiffView/DiffView.ts';
import { FileFilter } from './FileFilter.ts';
import { shownFiles } from './fileSelection.ts';
import {
  EnterSearch,
  FocusDiff,
  FocusSearch,
  FocusSetting,
  LeaveSidebar,
  OpenInEditor,
  ReadReview,
  ReadSelected,
  ReviewMessage,
  ReviewViewNoDeps,
  SaveChoices,
  SaveComments,
  SaveMarks,
  SearchText,
  WaitForNotice,
} from './ReviewView.ts';
import { ViewMenu } from './ViewMenu.ts';

const review: typeof Review.Type = {
  branch: 'topic',
  base: 'main',
  files: [
    {
      path: 'one.ts',
      status: 'M',
      first: 0,
      pages: [1],
      group: 'code',
      additions: 1,
      deletions: 1,
    },
    {
      path: 'pnpm-lock.yaml',
      status: 'A',
      first: 1,
      pages: [1],
      group: 'generated',
      reason: 'lock file',
      additions: 1,
      deletions: 0,
    },
  ],
};

const choices = (grouping: 'folder' | 'kind') => ({
  grouping,
  rendered: true,
  layout: 'automatic' as const,
  oneFile: false,
  wrap: true,
  hideWhitespace: true,
  sidebar: true,
  hide: '',
  hideEverywhere: '',
  elsewhere: {},
  font: '',
  textSize: 13,
  tabWidth: 4 as const,
  syntaxTheme: 'lagotto' as const,
  commentKey: 'shiftEnter' as const,
  editor: '',
});

const marks = { viewed: [], parts: [], changed: [], queue: [], cleared: [] };

const loaded = ReviewMessage.LoadedReview({
  comments: { shown: [] },
  repositories: [],
  review,
  marks,
  choices: choices('kind'),
});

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
      .expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yamlAdded' }))
      .toExist();
  }),
);

it.effect('shows the host failure', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene
      .resolve(ReadReview, ReviewMessage.FailedReview({ message: 'No base' }))
      .expect(HtmlLocator.role('alert'))
      .toHaveText('No base');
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

it.effect('a successful review replaces an earlier failure', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, ReviewMessage.FailedReview({ message: 'Offline' })).send(loaded);

    expect(story.model).toEqual({
      state: 'ready',
      review: {
        ...review,
        files: [
          { ...review.files[0], group: 'Code', kind: 'change', label: 'Modified' },
          {
            ...review.files[1],
            group: 'Generated',
            kind: 'new',
            label: 'Added · Starts closed: lock file',
            note: 'Starts closed: lock file',
            closed: true,
          },
        ],
      },
      version: 0,
      load: { step: 'none', version: 0 },
      loadProblem: undefined,
      newer: undefined,
      updated: [],
      visible: true,
      gone: undefined,
      saves: 0,
      groups: [
        { name: 'Code', count: 1 },
        { name: 'Generated', count: 1 },
      ],
      query: '',
      mode: 'name',
      found: undefined,
      at: 0,
      openMatches: [],
      searchProblem: undefined,
      kinds: [],
      only: '',
      pinned: undefined,
      selection: [],
      anchor: [],
      outside: undefined,
      choices: choices('kind'),
      unsaved: {},
      exposed: [],
      problem: undefined,
      viewed: [],
      parts: [],
      replaced: [],
      changed: [],
      queue: [],
      cleared: [],
      unsavedMarks: [],
      unsavedPlaces: [],
      unsavedWaited: [],
      undoable: [],
      queueBefore: [],
      pointed: undefined,
      marksProblem: undefined,
      sorted: [0, 1],
      comments: [],
      unsavedComments: [],
      savingComments: false,
      commentsProblem: undefined,
      deletedComments: [],
      order: [0, 1],
      sections: [
        { name: 'Review', files: [], flat: true, folded: false },
        { name: 'Files', files: [0, 1], flat: false, folded: false },
        { name: 'Done', files: [], flat: true, folded: true },
      ],
      matching: [0, 1],
      waiting: [],
      rows: [0, 1],
      listed: [0, 1],
      hidden: [],
      hiddenBy: { lagottoFile: 0, everywhere: 0 },
      passed: [],
      repositories: [],
      settings: { open: false, page: undefined, scope: undefined },
      lacksFont: false,
      fonts: [],
      fileProblem: undefined,
      selected: 0,
      recent: [],
      act: 'visit',
      target: 0,
      sequence: 0,
      closed: [1],
      folders: { open: false, closed: false },
      foldFolders: { closed: false, sequence: 0 },
      reached: '',
      shown: [null, null],
      opened: [],
      copyFailed: false,
      editorProblem: undefined,
      copyable: false,
      drawn: 'split',
    });
  }),
);

it.effect('keeps the same files mounted through navigation until a new review loads', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    story.resolve(ReadReview, loaded);

    const files = () => {
      const model = story.model;

      if (model.state !== 'ready') {
        throw new Error('Expected a loaded review');
      }

      return model.review.files;
    };

    const initial = files();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.ViewedFile({ index: 0 }));
    expect(files()).toBe(initial);

    story.send(
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: { ...review, files: [] },
        marks,
        choices: choices('kind'),
      }),
    );

    expect(files()).toEqual([]);
  }),
);

it.effect('narrows by name and kind, counts the files and shows all again', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const count = HtmlLocator.role('status');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.expect(count).toHaveText('2 files');

    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'ONE' });
    scene.expect(count).toHaveText('1 of 2 files');

    scene.childEmit(FileFilter, { _tag: 'PickedKind', kind: 'Generated' });
    scene.expect(count).toHaveText('0 of 2 files');
    scene.expect(Locator.text('No files match.')).toExist();
    scene.expect(HtmlLocator.role('heading', { level: 2 })).toHaveCount(0);

    scene.click('Show all');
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

const mixed = {
  ...review,
  files: ['src/a.ts', 'src/a.test.ts', 'docs/guide.md'].map((path, index) => ({
    path,
    status: 'M',
    first: index,
    pages: [1],
    group: 'code' as const,
    additions: 1,
    deletions: 0,
  })),
};

it.effect('regrouping keeps the open file and the filter, and is saved', () =>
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
    story.send(ReviewMessage.TypedQuery({ query: 'src' }));
    story.send(ReviewMessage.PickedChoices({ changes: { grouping: 'folder' } }));

    story
      .expectExact(SaveChoices.make({ changes: { grouping: 'folder' } }))
      .resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { grouping: 'folder' } }));

    expect(story.model).toMatchObject({
      choices: { grouping: 'folder', rendered: true },
      order: [2, 1, 0],
      selected: 1,
      listed: [1, 0],
    });

    story.send(ReviewMessage.PickedChoices({ changes: { grouping: 'kind' } }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { grouping: 'kind' } }));

    expect(story.model).toMatchObject({
      choices: { grouping: 'kind' },
      listed: [0, 1],
      selected: 1,
    });
  }),
);

it.effect('a review opened by folder starts at the first file in the tree', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks,
        choices: choices('folder'),
      }),
    );

    expect(story.model).toMatchObject({ order: [2, 1, 0], selected: 2 });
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

it.effect('N and P follow the files listed, in their order, and stop at the ends', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const heading = scene.expect(HtmlLocator.role('heading', { level: 2 }));

    const folders = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review: mixed,
      marks,
      choices: choices('folder'),
    });

    scene.resolve(ReadReview, folders).expectMount(ResizePanel({}));
    heading.toHaveText('docs/guide.mdModified');
    scene.fireDocument('keydown', { key: 'p' });
    heading.toHaveText('docs/guide.mdModified');
    scene.fireDocument('keydown', { key: 'n' });
    heading.toHaveText('src/a.test.tsModified');
    scene.fireDocument('keydown', { key: 'n' }).fireDocument('keydown', { key: 'n' });
    heading.toHaveText('src/a.tsModified');

    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: '.ts' });
    scene.fireDocument('keydown', { key: 'p' }).fireDocument('keydown', { key: 'p' });
    heading.toHaveText('src/a.test.tsModified');
  }),
);

it.effect('goes to a closed file without opening it', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.PressedNextChange());
    expect(story.model).toMatchObject({ act: 'step', target: 1, sequence: 1 });
    story.send(ReviewMessage.PressedPreviousChange());
    expect(story.model).toMatchObject({ act: 'step', target: -1, sequence: 2 });
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ selected: 1, act: 'visit', target: 1, sequence: 3 });
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 1, act: 'visit', target: 1, sequence: 4 });
  }),
);

it.effect('J and K are handled when nothing is being typed', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.fireDocument('keydown', { key: 'j' }).expectHandled();
    scene.fireDocument('keydown', { key: 'k' }).expectHandled();
  }),
);

it.effect('J is ignored while typing and while a dialog is open', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const key of ['j', 'k', 'n', 'p']) {
      scene.fireDocument('keydown', { key, editable: true }).expectIgnored();
      scene.fireDocument('keydown', { key, modal: true }).expectIgnored();
      scene.fireDocument('keydown', { key, ctrl: true }).expectIgnored();
    }
  }),
);

it.effect('says the file and line of the change it reached', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story
      .resolve(ReadReview, loaded)
      .send(ReviewMessage.ReachedChange({ index: 0, line: 12, removed: false }));

    expect(story.model).toMatchObject({ reached: 'one.ts, line 12' });

    story.send(ReviewMessage.ReachedChange({ index: 0, line: 5, removed: true }));
    expect(story.model).toMatchObject({ reached: 'one.ts, removed line 5' });
    story.send(ReviewMessage.ReachedChange({ index: 1, line: 0, removed: false }));
    expect(story.model).toMatchObject({ reached: 'pnpm-lock.yaml' });
    story.send(ReviewMessage.ReachedChange({ index: 1, line: 0, removed: false }));
    expect(story.model).toMatchObject({ reached: 'pnpm-lock.yaml\u00A0' });
  }),
);

it.effect('closing a file from its menu keeps the reviewer in place', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.ToggledFile({ index: 1 }));

    expect(story.model).toMatchObject({ selected: 0, act: 'toggle', target: 1, sequence: 1 });
  }),
);

it.effect('shows a whole file from its menu', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.TurnedWhole({ index: 1 }));

    expect(story.model).toMatchObject({ selected: 0, act: 'turnWhole', target: 1, sequence: 1 });
  }),
);

it.effect.each([
  ['rendered', [null, 'part', null]],
  ['source', ['part', 'part', null]],
] as const)('knows at first which files hide code, with Markdown %s', ([markdown, shown]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const gaps = [[1, 1, 9] as const, [12, 12] as const];

    const files = review.files.flatMap((file, index) => [
      { ...file, gaps, markdown: index === 0 },
      ...(index === 1 ? [{ ...file, gaps, path: 'a.png', picture: true }] : []),
    ]);

    const saved = { ...choices('kind'), rendered: markdown === 'rendered' };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: { ...review, files },
        marks,
        choices: saved,
      }),
    );

    expect(story.model).toMatchObject({ shown });
  }),
);

it.effect.each([
  [true, null],
  [false, 'part'],
] as const)('with Show rendered %s, an SVG shows %s of its code at first', ([rendered, shown]) =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const gaps = [[1, 1, 9] as const, [12, 12] as const];
    const files = review.files.map((file) => ({ ...file, gaps, image: true }));

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: { ...review, files },
        marks,
        choices: { ...choices('kind'), rendered },
      }),
    );

    expect(story.model).toMatchObject({ shown: files.map(() => shown) });
  }),
);

it.effect('remembers how much a file shows, for its menus', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded);
    const files = [{ index: 1, shown: 'whole' as const, opened: [] }];

    story.send(ReviewMessage.ChangedShown({ files }));

    expect(story.model).toMatchObject({ shown: [null, 'whole'] });
  }),
);

it.effect('collapses and expands all files without leaving the current one', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.FoldedFiles({ closed: true }));
    expect(story.model).toMatchObject({ selected: 0, act: 'collapseAll', sequence: 1 });
    story.send(ReviewMessage.FoldedFiles({ closed: false }));
    expect(story.model).toMatchObject({ selected: 0, act: 'expandAll', sequence: 2, viewed: [] });
  }),
);

it.effect('asks the tree to fold its folders once for each press', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.FoldedFolders({ closed: true }));
    expect(story.model).toMatchObject({ foldFolders: { closed: true, sequence: 1 }, sequence: 0 });
    story.send(ReviewMessage.FoldedFolders({ closed: false }));
    expect(story.model).toMatchObject({ foldFolders: { closed: false, sequence: 2 } });
  }),
);

it.effect('says when copying failed for a while, or until the next menu opens', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toHaveText('Could not copy');
    scene.resolve(WaitForNotice, ReviewMessage.CompletedNotice()).expect(alert).toBeAbsent();

    scene
      .childEmit(ActionMenu, '0', { _tag: 'FailedCopy' })
      .expect(alert)
      .toHaveText('Could not copy');

    scene.childEmit(ActionMenu, '0', { _tag: 'OpenedMenu' }).expect(alert).toBeAbsent();
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toExist();
    scene.childEmit(ActionMenu, '0', { _tag: 'StartedCopy' }).expect(alert).toBeAbsent();
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toExist();
    scene.childEmit(DiffView, { _tag: 'StartedCopy' }).expect(alert).toBeAbsent();
    scene.childEmit(DiffView, { _tag: 'FailedCopy' }).expect(alert).toExist();
    scene.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
  }),
);

const withEditor = (editor: string) =>
  ReviewMessage.LoadedReview({
    repositories: [],
    review: { ...review, files: review.files.map((file) => ({ ...file, status: 'M' })) },
    marks,
    comments: { shown: [] },
    choices: { ...choices('kind'), editor },
  });

it.effect('opens the line that the diff locates, and says when that failed', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');
    const place = { index: 1, line: 7 };

    scene.resolve(ReadReview, withEditor('ed {file}')).expectMount(ResizePanel({}));
    scene.fireDocument('keydown', { key: 'e' });
    scene.childEmit(DiffView, { _tag: 'LocatedLine', ...place });
    scene.expectExact(OpenInEditor.make(place));
    scene.resolve(OpenInEditor, ReviewMessage.FailedEditor({ message: 'Cannot find “ed”' }));
    scene.expect(alert).toHaveText('Cannot find “ed”');
    scene.childEmit(DiffView, { _tag: 'LocatedLine', ...place });
    scene.expect(alert).toBeAbsent();
    scene.resolve(OpenInEditor, ReviewMessage.OpenedEditor());
  }),
);

it.effect('asks the diff for the current line, or for a line of the file that was clicked', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.PickedEditor({}));
    expect(story.model).toMatchObject({ act: 'locate', target: -1, sequence: 1 });
    story.send(ReviewMessage.PickedEditor({ index: 1 }));
    expect(story.model).toMatchObject({ selected: 0, act: 'locate', target: 1, sequence: 2 });
    story.send(ReviewMessage.TypedQuery({ query: 'nothing has this name' }));
    story.send(ReviewMessage.PickedEditor({}));
    expect(story.model).toMatchObject({ sequence: 2 });
  }),
);

it.effect.each([[''], ['sh -c "ed {file}"']])(
  'opens Settings at the field for the editor command %j',
  ([editor]) =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});

      story.resolve(ReadReview, withEditor(editor ?? ''));
      story.send(ReviewMessage.LocatedLine({ index: 0, line: 7 }));
      story.resolve(HtmlCommand.WaitForPaint, undefined);
      expect(story.model).toMatchObject({ settings: { open: true, page: 'files' } });
      story.expectExact(FocusSetting.make({ setting: 'editor' }));
      story.resolve(FocusSetting, ReviewMessage.MovedFocus());
    }),
);

it.effect('says why a deleted file does not open', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const files = review.files.map((file) => ({ ...file, status: 'D' }));

    const gone = ReviewMessage.LoadedReview({
      repositories: [],
      review: { ...review, files },
      marks,
      comments: { shown: [] },
      choices: { ...choices('kind'), editor: 'ed {file}' },
    });

    story.resolve(ReadReview, gone).send(ReviewMessage.LocatedLine({ index: 0, line: 1 }));
    // The answer about an earlier file.
    story.send(ReviewMessage.OpenedEditor());

    expect(story.model).toMatchObject({
      editorProblem: 'one.ts is deleted, so no editor can open it.',
    });

    const changes = { editor: 'zed {file}' };

    story.send(ReviewMessage.PickedChoices({ changes }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes }));
    expect(story.model).toMatchObject({ editorProblem: undefined });
  }),
);

it.effect('opens the saved Markdown default and reports a failed save', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    const source = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: { ...choices('kind'), rendered: false },
    });

    scene.resolve(ReadReview, source).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedRendered', rendered: true });
    scene.expectExact(SaveChoices.make({ changes: { rendered: true } }));

    scene.resolve(
      SaveChoices,
      ReviewMessage.FailedSave({ changes: { rendered: true }, message: 'Disk full' }),
    );

    scene.expect(alert).toHaveText('Disk full');
    scene.click('Close').expect(alert).toBeAbsent();
  }),
);

it.effect('says what is wrong with the saved choices until a save replaces them', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    const damaged = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: choices('folder'),
      problem: 'Damaged',
    });

    scene.resolve(ReadReview, damaged).expectMount(ResizePanel({}));
    scene.expect(alert).toHaveText('Damaged');
    scene.childEmit(CommandMenu, { _tag: 'PickedGrouping', grouping: 'kind' });
    scene.expect(alert).toHaveText('Damaged');

    scene
      .resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { grouping: 'kind' } }))
      .expect(alert)
      .toBeAbsent();
  }),
);

it.effect('starts with the saved width and saves a new one without moving the files', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const wide = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: { ...choices('kind'), filesWidth: 320 },
    });

    scene.resolve(ReadReview, wide).expectMount(ResizePanel({ width: 320 }));
    scene.mounted(ResizePanel, { width: 400 }).expectMount(ResizePanel({ width: 400 }));
    scene.expectExact(SaveChoices.make({ changes: { filesWidth: 400 } }));
    scene.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { filesWidth: 400 } }));
  }),
);

const pick = (changes: typeof ChoiceChanges.Type) => ReviewMessage.PickedChoices({ changes });
const saved = (changes: typeof ChoiceChanges.Type) => ReviewMessage.SavedChoices({ changes });

const failed = (changes: typeof ChoiceChanges.Type) =>
  ReviewMessage.FailedSave({ changes, message: 'Disk full' });

it.effect('saves a choice that failed together with the next one', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const both = { grouping: 'folder', filesWidth: 400 } as const;

    story.resolve(ReadReview, loaded).send(pick({ grouping: 'folder' }));
    story.resolve(SaveChoices, failed({ grouping: 'folder' }));
    story.send(pick({ filesWidth: 400 }));
    story.expectExact(SaveChoices.make({ changes: both }));
    expect(story.model).toMatchObject({ problem: 'Disk full' });
    story.resolve(SaveChoices, saved(both));
    expect(story.model).toMatchObject({ choices: both, unsaved: {}, problem: undefined });
  }),
);

it.effect('sends each choice at once, without those still being saved', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const grouping = SaveChoices.make({ changes: { grouping: 'folder' } });
    const width = SaveChoices.make({ changes: { filesWidth: 300 } });

    story.resolve(ReadReview, loaded).send(pick({ grouping: 'folder' }));
    story.keepPending(SaveChoices).send(pick({ filesWidth: 300 }));
    story.expectExact(grouping, width);
    story.resolve(grouping, failed({ grouping: 'folder' }));
    story.resolve(width, saved({ filesWidth: 300 }));

    expect(story.model).toMatchObject({
      unsaved: { grouping: 'folder' },
      problem: 'Disk full',
    });
  }),
);

it.effect('remembers the newest choice when an earlier or a later save of it fails', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const wide = SaveChoices.make({ changes: { filesWidth: 400 } });
    const narrower = SaveChoices.make({ changes: { filesWidth: 300 } });

    story.resolve(ReadReview, loaded).send(pick({ filesWidth: 400 }));
    story.keepPending(SaveChoices).send(pick({ filesWidth: 300 }));
    story.resolve(wide, failed({ filesWidth: 400 }));
    expect(story.model).toMatchObject({ unsaved: { filesWidth: 300 } });
    story.resolve(narrower, saved({ filesWidth: 300 }));
    expect(story.model).toMatchObject({ unsaved: {}, problem: undefined });

    story.send(pick({ filesWidth: 400 }));
    story.keepPending(SaveChoices).send(pick({ filesWidth: 300 }));
    story.resolve(wide, saved({ filesWidth: 400 }));
    story.resolve(narrower, failed({ filesWidth: 300 }));
    expect(story.model).toMatchObject({ unsaved: { filesWidth: 300 }, problem: 'Disk full' });
  }),
);

it.effect('saves the layout picked in either menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const layout of ['unified', 'split', 'automatic'] as const) {
      for (const menu of [ViewMenu, CommandMenu]) {
        scene.childEmit(menu, { _tag: 'PickedLayout', layout });
        scene.expectExact(SaveChoices.make({ changes: { layout } }));
        scene.resolve(SaveChoices, saved({ layout }));
      }
    }
  }),
);

it.effect('draws the picked layout in place, and knows which one is drawn', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.ChangedLayout({ layout: 'unified' }));
    expect(story.model).toMatchObject({ choices: { layout: 'automatic' }, drawn: 'unified' });
    story.send(pick({ layout: 'split' }));
    story.resolve(SaveChoices, saved({ layout: 'split' }));
    expect(story.model).toMatchObject({ choices: { layout: 'split' }, selected: 0, sequence: 0 });
  }),
);

it.effect('saves whether long lines wrap, from either menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const menu of [ViewMenu, CommandMenu]) {
      for (const wrap of [false, true]) {
        scene.childEmit(menu, { _tag: 'PickedWrap', wrap });
        scene.expectExact(SaveChoices.make({ changes: { wrap } }));
        scene.resolve(SaveChoices, saved({ wrap }));
      }
    }
  }),
);

// Three lines of the whole diff change only in whitespace. A gap hides code on both sides.
const spaced: typeof Review.Type = {
  ...review,
  files: [
    {
      path: 'one.ts',
      status: 'M',
      first: 0,
      pages: [4],
      gaps: [[1, 1, 4]],
      group: 'code',
      additions: 2,
      deletions: 2,
      quiet: {
        first: 1,
        pages: [1],
        additions: 1,
        deletions: 0,
        shown: { old: [], new: [[6, 6]] },
        all: { old: [[5, 6]], new: [[5, 6]] },
        starts: { quiet: [[5, 5]], whole: [[5, 5]] },
      },
    },
  ],
};

const five: typeof Marks.Type = {
  viewed: [],
  parts: [{ index: 0, lines: { old: [], new: [[5, 5]] }, left: 3 }],
  changed: [],
  queue: [],
  cleared: [],
};

const spacedReview = ReviewMessage.LoadedReview({
  comments: { shown: [] },
  repositories: [],
  review: spaced,
  marks: five,
  choices: choices('kind'),
});

it.effect('one file can show its whitespace changes until the choice for all changes', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const turn = ReviewMessage.ToggledWhitespace({ index: 0 });
    const hiding = { exposed: [], parts: [{ left: 1 }], shown: [null] };

    story.resolve(ReadReview, spacedReview);
    expect(story.model).toMatchObject(hiding);
    story.send(turn);
    // Only the diff knows when it is drawn anew, so what it shows stays until it says so.
    expect(story.model).toMatchObject({ exposed: [0], parts: [{ left: 3 }], shown: [null] });
    story.send(turn);
    expect(story.model).toMatchObject(hiding);
    story.send(turn).send(pick({ hideWhitespace: false }));
    story.expectExact(SaveChoices.make({ changes: { hideWhitespace: false } }));
    story.resolve(SaveChoices, saved({ hideWhitespace: false }));
    expect(story.model).toMatchObject({ exposed: [], parts: [{ left: 3 }] });
    story.send(pick({ hideWhitespace: true }));
    story.resolve(SaveChoices, saved({ hideWhitespace: true }));
    expect(story.model).toMatchObject(hiding);
  }),
);

it.effect('saves whether whitespace changes hide, from either menu', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));

    for (const menu of [ViewMenu, CommandMenu]) {
      for (const hide of [false, true]) {
        scene.childEmit(menu, { _tag: 'PickedWhitespace', hide });
        scene.expectExact(SaveChoices.make({ changes: { hideWhitespace: hide } }));
        scene.resolve(SaveChoices, saved({ hideWhitespace: hide }));
      }
    }
  }),
);

it.effect('closes and opens the sidebar, and saves it', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const closed = { sidebar: false };
    const hidden = HtmlLocator.role('button', { name: 'Show sidebar, topic against main' });
    const [{ ctrl = false, meta = false } = {}] = hotkey(commands.sidebar, undefined);
    const hide = { name: 'Hide sidebar' };

    const opened = () => {
      scene.expectExact(SaveChoices.make({ changes: { sidebar: true } }));
      scene.resolve(SaveChoices, saved({ sidebar: true }));
    };

    const left = () => {
      scene.expectExact(SaveChoices.make({ changes: closed }), LeaveSidebar.make({}));
      scene.resolve(SaveChoices, saved(closed));
      scene.resolve(LeaveSidebar, ReviewMessage.LeftSidebar());
    };

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.click(HtmlLocator.role('button', hide));
    left();
    scene.expect(hidden).toHaveAttribute('aria-expanded', 'false');
    scene.fireDocument('keydown', { key: 'b', ctrl, meta, editable: true }).expectHandled();
    opened();
    scene.expect(HtmlLocator.role('button', hide)).toHaveAttribute('aria-expanded', 'true');
    scene.childEmit(CommandMenu, { _tag: 'PickedSidebar' });
    left();
    scene.childEmit(FileFilter, { _tag: 'PressedSearch', again: false });
    opened();
    scene.childEmit(FileFilter, { _tag: 'PressedSearch', again: false }).expectNone();
    scene.mounted(ResizePanel, { open: false });
    left();
    scene.mounted(ResizePanel, { open: true });
    opened();
  }),
);

it.effect('the button of a closed sidebar says how many files a filter shows', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const closed = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks,
      choices: { ...choices('kind'), sidebar: false },
    });

    const shows = 'Show sidebar, topic against main';

    scene.resolve(ReadReview, closed).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedKind', kind: 'Generated' });

    const counted = HtmlLocator.role('button', { name: shows + ', 1 of 2 files shown' });

    scene.expect(counted).toHaveAttribute('data-marked', '');
    scene.childEmit(CommandMenu, { _tag: 'PickedAll' });

    const plain = HtmlLocator.role('button', { name: shows });

    scene.expect(plain).toHaveAttribute('data-marked', false);
    scene.childEmit(FileFilter, { _tag: 'TypedQuery', query: 'n' });
    scene.expect(plain).toHaveAttribute('data-marked', false);
    scene.childEmit(FileTree, { _tag: 'ToggledFiles', files: [0] });
    scene.expect(counted).toHaveAttribute('data-marked', '');
  }),
);

const saveMark = (index: number, viewed: boolean) => SaveMarks.make({ marks: [{ index, viewed }] });

const press = (index: number) => ReviewMessage.TurnedFile({ index });

it.effect('Space marks the current file and goes to the next one not viewed, around the end', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    const save = (index: number, viewed: boolean) => {
      const sent = [{ index, viewed }];
      const command = SaveMarks.make({ marks: sent });

      story.expectExact(command).resolve(command, ReviewMessage.SavedMarks({ marks: sent }));
    };

    const folders = { review: mixed, comments: { shown: [] }, marks: { ...marks, viewed: [0] } };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({ ...folders, repositories: [], choices: choices('folder') }),
    );

    // The tree lists 2, 1 and 0.
    story.send(ReviewMessage.ClickedFile({ index: 1 })).send(press(1));
    save(1, true);
    expect(story.model).toMatchObject({ viewed: [0, 1], selected: 2, act: 'visit', target: 2 });

    story.send(press(2));
    save(2, true);
    expect(story.model).toMatchObject({ viewed: [0, 1, 2], listed: [], selected: 2 });

    story.send(ReviewMessage.ClickedFile({ index: 2 })).send(press(2));
    save(2, false);
    expect(story.model).toMatchObject({ viewed: [0, 1], listed: [2], visiting: undefined });
  }),
);

it.effect('the checkbox makes the next file current without going to it', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'ToggledViewed', index: 0 });
    scene.expectExact(saveMark(0, true));
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 0, viewed: true }] }));
    scene.expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yamlAdded' })).toExist();
    scene.expect(Locator.text('1 of 2 viewed')).toExist();

    scene.childEmit(ActionMenu, '0', { _tag: 'ToggledViewed', index: 1 });
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    scene.expect(Locator.text('All 2 viewed')).toExist();
  }),
);

const comment = {
  id: 'a',
  index: 0,
  text: 'Why?',
  lines: { old: [], new: [[3, 3] as const] },
  under: 'new' as const,
};

const saveComment = (text: string) => SaveComments.make({ comments: [{ ...comment, text }] });

it.effect('saves a comment, and says when that fails', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const message = 'Could not save your comment.';

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'ChangedComment', comment });
    scene.expectExact(saveComment('Why?'));

    scene.resolve(SaveComments, ReviewMessage.FailedComments({ comments: [comment], message }));

    scene.expect(HtmlLocator.role('alert')).toHaveText(message);

    scene.childEmit(DiffView, { _tag: 'ChangedComment', comment: { ...comment, text: 'Why so?' } });
    scene.expectExact(saveComment('Why so?'));
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(HtmlLocator.role('alert')).toBeAbsent();
  }),
);

it.effect('brings a deleted comment back and saves it again', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [comment] } }),
    );

    scene.expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'DroppedComment', comment });
    scene.expectExact(saveComment(''));
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(Locator.text('Comment deleted.')).toExist();

    scene.click(HtmlLocator.role('button', { name: 'Undo' }));
    scene.expectExact(saveComment('Why?'), FocusDiff);
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(HtmlLocator.role('button', { name: 'Undo' })).toBeAbsent();
  }),
);

it.effect('Space marks nothing while no file is listed', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.TypedQuery({ query: 'nothing' }));
    story.send(press(0));
    expect(story.model).toMatchObject({ viewed: [] });
  }),
);

it.effect('a filter leaves the count alone, and Space stays among the files listed', () =>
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

    story.send(ReviewMessage.TypedQuery({ query: 'src' }));
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(press(1));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    expect(story.model).toMatchObject({ viewed: [1], listed: [0, 1], selected: 0 });
  }),
);

it.effect('viewed files start closed, and one that changed since starts open and says so', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const known = { viewed: [0], parts: [], changed: [1], queue: [], cleared: [] };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review,
        marks: known,
        choices: choices('kind'),
      }),
    );

    expect(story.model).toMatchObject({ closed: [0], changed: [1] });
    story.send(ReviewMessage.ToggledViewed({ index: 1 }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    expect(story.model).toMatchObject({ viewed: [0, 1], changed: [] });
  }),
);

it.effect('lines show what is left, and the last ones finish the file', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const known = { viewed: [], parts: [{ index: 0, lines: linesFrom([], [2]), left: 1 }] };
    const rest = { index: 0, lines: linesFrom([1], []) };
    const sent = [{ ...rest, viewed: true }];

    scene.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review,
        marks: { ...known, changed: [], queue: [], cleared: [] },
        choices: choices('kind'),
      }),
    );

    scene.expectMount(ResizePanel({})).expect(Locator.text('0 of 2 viewed')).toExist();
    scene.childEmit(DiffView, { _tag: 'MarkedLines', picked: [rest], viewed: true, go: true });

    scene.expectExact(SaveMarks.make({ marks: sent }));
    scene.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: sent }));
    scene.expect(Locator.text('1 of 2 viewed')).toExist();
    scene.expect(HtmlLocator.role('heading', { name: 'pnpm-lock.yamlAdded' })).toExist();
  }),
);

const failure = (index: number, viewed: boolean) =>
  ReviewMessage.FailedMarks({ marks: [{ index, viewed }], message: 'Disk full' });

it.effect('says when a mark is not saved, and sends it again as it is now', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const alert = HtmlLocator.role('alert');

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'ToggledViewed', index: 0 });
    scene.resolve(SaveMarks, failure(0, true)).expect(alert).toHaveText('Disk full');
    scene.expect(Locator.text('1 of 2 viewed')).toExist();

    scene.childEmit(DiffView, { _tag: 'ToggledViewed', index: 1 });

    const both = [
      { index: 0, viewed: true },
      { index: 1, viewed: true },
    ];

    scene.expectExact(SaveMarks.make({ marks: both }));

    scene
      .resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: both }))
      .expect(alert)
      .toBeAbsent();
  }),
);

it.effect('says what is wrong with the saved marks beside other problems', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const damaged = ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review,
      marks: { ...marks, problem: 'Damaged marks' },
      choices: choices('kind'),
      problem: 'Damaged choices',
    });

    scene.resolve(ReadReview, damaged).expectMount(ResizePanel({}));
    scene.expect(HtmlLocator.role('alert')).toHaveCount(2);
  }),
);

it.effect('leaves marking from the command menu to the diff, which knows what is on screen', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: mixed,
        marks,
        choices: choices('folder'),
      }),
    );

    // The diff saw another file as the current one.
    story.send(press(0));
    expect(story.model).toMatchObject({ viewed: [] });

    story.send(ReviewMessage.PickedViewed());
    expect(story.model).toMatchObject({ viewed: [], act: 'file' });

    story.send(ReviewMessage.PickedLines());
    expect(story.model).toMatchObject({ viewed: [], parts: [], act: 'part' });
  }),
);

const foundLine = (file: number, line: number, count = 1) => ({
  file,
  line,
  count,
  kind: 'added' as const,
  places: [
    [0, line],
    [0, line],
  ] as const,
  excerpt: ['call ', 'retry', '();'] as const,
});

const answer = (query: string, lines: readonly ReturnType<typeof foundLine>[], more = false) =>
  ReviewMessage.FoundText({ query, found: { lines, more, hidden: 0 } });

const startTextSearch = Effect.fn('startTextSearch')(function* (query: string) {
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

  story.send(ReviewMessage.PressedSearch({ again: false }));
  story.send(ReviewMessage.TypedQuery({ query }));

  return story;
});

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
      ReviewMessage.ChangedShown({ files: [{ index: 0, shown: 'part', opened: shownLines }] }),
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
      ReviewMessage.ChangedShown({ files: [{ index: 0, shown: 'part', opened: [[1, 25]] }] }),
    );

    story.resolve(SearchText, answer('retry', [foundLine(0, 6), foundLine(0, 30)], true));
    expect(story.model).toMatchObject({ at: 0, sequence: before });

    story.send(ReviewMessage.ChangedShown({ files: [{ index: 0, shown: 'part', opened: [] }] }));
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
    const hiding = { ...spaced, lagottoFile: { hide: ['*'] } };

    story.resolve(ReadReview, ReviewMessage.LoadedReview({ ...spacedReview, review: hiding }));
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

const hiding = (hide: string) => ({ ...choices('kind'), hide });

const startFilter = Effect.fn('startFilter')(function* (hide: string) {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(
    ReadReview,
    ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review: mixed,
      marks,
      choices: hiding(hide),
    }),
  );

  return story;
});

const saveHide = (hide: string) => SaveChoices.make({ changes: { hide } });

it.effect('opens with the saved files hidden, at the first one that is left', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('src/a.ts');

    expect(story.model).toMatchObject({ listed: [1, 2], hidden: [0], selected: 1, target: 1 });
  }),
);

it.effect('Only and Hide work together, and only Hide is saved', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.TypedOnly({ patterns: 'src/' }));
    expect(story.model).toMatchObject({ listed: [0, 1], hidden: [2] });

    story.send(ReviewMessage.PickedChoices({ changes: { hide: '*.test.ts' } }));
    story.expectExact(saveHide('*.test.ts'));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: '*.test.ts' } }));
    expect(story.model).toMatchObject({ listed: [0], hidden: [1, 2] });

    story.send(ReviewMessage.ClickedShowAll());
    story.expectExact(saveHide(''));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: '' } }));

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
    scene.expect(Locator.text('2 of 2 files hidden')).toExist();
    scene.click('Show all files');
    scene.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: '' } }));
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

const place = (index: number, off = false) => ({ index, place: 'review' as const, off });

it.effect('R and L sort the files to review, and Space starts with the first of them', () =>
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

it.effect('a click on a checkbox goes on to the file that takes its place, not to Review', () =>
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

it.effect('Clear the rest leaves Review and files viewed in part, and goes on to one of them', () =>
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
    scene.expectExact(saveHide('docs/, *.yaml'));
    scene.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: 'docs/, *.yaml' } }));
    scene.expect(Locator.text('1 of 2 files hidden')).toExist();
  }),
);

it.effect('a search by name goes to the first file it finds, unless the current one is found', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('');

    story.send(ReviewMessage.TypedQuery({ query: 'test' }));
    expect(story.model).toMatchObject({ listed: [1], selected: 1, act: 'visit' });
    story.send(ReviewMessage.TypedQuery({ query: '' }));
    story.send(ReviewMessage.TypedQuery({ query: 'src' }));
    expect(story.model).toMatchObject({ listed: [0, 1], selected: 1 });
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

    scene.click('Show all');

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

it.effect('hiding the current match elsewhere goes on from the file on screen', () =>
  Effect.gen(function* () {
    const story = yield* startTextSearch('retry');
    const found = [foundLine(0, 3), foundLine(1, 4), foundLine(2, 5)];

    story.resolve(SearchText, answer('retry', found));
    story.send(ReviewMessage.ViewedFile({ index: 2 }));
    story.send(ReviewMessage.PickedChoices({ changes: { hide: 'src/a.ts' } }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: 'src/a.ts' } }));
    story.resolve(SearchText, answer('retry', found.slice(1)));
    expect(story.model).toMatchObject({ at: 1, selected: 2 });
  }),
);

it.effect('Show all keeps what is saved to hide when it hides nothing here', () =>
  Effect.gen(function* () {
    const story = yield* startFilter('*.snap');

    story.send(ReviewMessage.TypedQuery({ query: 'src' })).send(ReviewMessage.ClickedShowAll());
    expect(story.model).toMatchObject({ query: '', choices: { hide: '*.snap' } });
    story.send(ReviewMessage.TypedOnly({ patterns: 'docs/' })).send(ReviewMessage.ClickedShowAll());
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
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: '' } }));
    expect(story.model).toMatchObject({ listed: [0, 1, 2], hidden: [] });
  }),
);

/** Four files in the order 0, 1, 2, 3, two in each folder. */
const four = {
  ...review,
  files: ['a/one.ts', 'a/two.ts', 'b/one.ts', 'b/two.ts'].map((path, index) => ({
    path,
    status: 'M',
    first: index,
    pages: [1],
    group: 'code' as const,
    additions: 1,
    deletions: 0,
  })),
};

const startWithFour = Effect.fn('startWithFour')(function* (oneFile?: boolean) {
  const story = yield* Story.make(ReviewViewNoDeps, {});

  story.resolve(
    ReadReview,
    ReviewMessage.LoadedReview({
      comments: { shown: [] },
      repositories: [],
      review: four,
      marks,
      choices: { ...choices('folder'), oneFile: oneFile === true },
    }),
  );

  return story;
});

const pressSpace = (story: Effect.Success<ReturnType<typeof startWithFour>>, index: number) => {
  story.send(ReviewMessage.TurnedFile({ index }));
  story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index, viewed: true }] }));
};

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

it.effect('N, P and Space stay within several selected files', () =>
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

/** Files 0 and 1 are in Review, and 2 and 3 in Files. */
const startInReview = Effect.fn('startInReview')(function* () {
  const story = yield* startWithFour();

  for (const index of [0, 1]) {
    story.send(ReviewMessage.ToggledReview({ index }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
  }

  story.send(ReviewMessage.ClickedFile({ index: 1 }));

  return story;
});

const passNotice = (story: Effect.Success<ReturnType<typeof startInReview>>) => {
  story.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
};

it.effect('N and P stop once between Review and Files, and say so', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();
    const next = ReviewMessage.PressedNextFile();
    const previous = ReviewMessage.PressedPreviousFile();

    story.send(next);

    expect(story.model).toMatchObject({
      selected: 1,
      reached: 'End of Review. Press N again for Files.',
    });

    story.send(next);
    expect(story.model).toMatchObject({ selected: 2 });
    passNotice(story);

    story.send(previous);

    expect(story.model).toMatchObject({
      selected: 2,
      reached: 'Start of Files. Press P again for Review.',
    });

    story.send(previous);
    expect(story.model).toMatchObject({ selected: 1 });
    passNotice(story);
  }),
);

it.effect('N stops again after the message is gone, or after the reader went elsewhere', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();
    const next = ReviewMessage.PressedNextFile();

    story.send(next);
    passNotice(story);
    expect(story.model).toMatchObject({ paused: undefined });
    story.send(next);
    expect(story.model).toMatchObject({ selected: 1 });
    story.send(ReviewMessage.PressedPreviousFile());
    expect(story.model).toMatchObject({ selected: 0 });
    story.send(next).send(next);
    expect(story.model).toMatchObject({ selected: 1 });
    passNotice(story);
  }),
);

it.effect('N does not promise Files when a search goes on in Done', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();

    for (const index of [2, 3]) {
      story.send(ReviewMessage.ClickedFile({ index }));
      pressSpace(story, index);
    }

    story.send(ReviewMessage.TypedQuery({ query: 'ts' }));
    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ selected: 2, paused: undefined });
  }),
);

it.effect('J and Space go on from Review to Files without a stop', () =>
  Effect.gen(function* () {
    const story = yield* startInReview();

    story.send(ReviewMessage.PickedOnly({ index: 1 }));
    story.send(ReviewMessage.PassedChanges({ index: 1, direction: 1 }));
    expect(story.model).toMatchObject({ selected: 2 });
    story.send(ReviewMessage.ClickedFile({ index: 0 }));
    pressSpace(story, 0);
    pressSpace(story, 1);
    expect(story.model).toMatchObject({ selected: 2, paused: undefined });
  }),
);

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

const move = (
  story: Effect.Success<ReturnType<typeof startWithFour>>,
  message: typeof ReviewMessage.Type,
) => {
  story.send(message).resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [] }));
};

it.effect('putting a file off goes on to the next selected one in Review', () =>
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

it.effect('a selected file is still in Review while a search by name does not match it', () =>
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

it.effect('R puts every selected file in Review, or all back, and the selection ends', () =>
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

it.effect('L puts every selected file in Review off, in their order', () =>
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

it.effect('files move before another one in Review, and to Done as not read', () =>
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
    scene.childEmit(FileTree, { _tag: 'Dropped', files: [0], section: 'Review' });
    scene.resolve(SaveMarks, done).expect(Locator.text('1 of 1 in Review')).toExist();
    scene.childEmit(FileTree, { _tag: 'Dropped', files: [1], section: 'Review' });
    scene.resolve(SaveMarks, done).expect(Locator.text('2 of 2 in Review')).toExist();
    scene.childEmit(FileTree, { _tag: 'Dropped', files: [1], section: 'Review', before: 0 });
    scene.resolve(SaveMarks, done).expect(Locator.text('1 of 2 in Review')).toExist();

    scene
      .childEmit(FileTree, { _tag: 'Dropped', files: [1], section: 'Files' })
      .resolve(SaveMarks, done);

    scene.childEmit(FileTree, { _tag: 'Dropped', files: [0], section: 'Done' });
    scene.resolve(SaveMarks, done).expect(Locator.text('0 of 2 viewed, 1 not read')).toExist();
  }),
);

it.effect('files that are dropped beside themselves in Review stay in their place', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.MovedFiles({ files: [0, 1, 2, 3], to: 'review' }));
    move(story, ReviewMessage.MovedFiles({ files: [1, 2], to: 'review', before: 2 }));
    expect(story.model).toMatchObject({ waiting: [0, 1, 2, 3] });
  }),
);

it.effect('a file from Review that was not saved as cleared is still from Review next time', () =>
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

it.effect('selected files that a filter hides are still in Review', () =>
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

it.effect('Shift selects from the current file after the one before it moves to Review', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ClickedFile({ index: 1 }));
    move(story, ReviewMessage.ToggledReview({}));
    story.send(ReviewMessage.ExtendedSelection({ files: [3], adding: false }));
    expect(story.model).toMatchObject({ listed: [2, 3], selected: 2 });
  }),
);

it.effect('one file alone gives way when it moves to Review, or is put off there', () =>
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

it.effect('selected files stay in the diff when they move to Review, and nothing leaves them', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    move(story, ReviewMessage.ToggledReview({ index: 3 }));
    story.send(ReviewMessage.ToggledFiles({ files: [2] }));
    expect(story.model).toMatchObject({ listed: [0, 2], selected: 0 });
    move(story, ReviewMessage.ToggledReview({ index: 0 }));
    expect(story.model).toMatchObject({ listed: [0, 2], selected: 2 });
    move(story, ReviewMessage.ToggledReview({ index: 2 }));
    expect(story.model).toMatchObject({ listed: [0, 2], sections: [{ files: [3, 0, 2] }, {}, {}] });
    move(story, ReviewMessage.PutOff({ index: 3 }));
    expect(story.model).toMatchObject({ listed: [0, 2], sections: [{ files: [0, 2, 3] }, {}, {}] });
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
    story.send(ReviewMessage.PressedSearch({ again: false }));
    story.send(ReviewMessage.TypedQuery({ query: 'retry' }));
    story.expectExact(SearchText.make({ ...search, files: [1] }));
    story.resolve(SearchText, answer('retry', [foundLine(1, 3)]));
    expect(story.model).toMatchObject({ listed: [1] });

    story.send(ReviewMessage.PressedNextFile());
    expect(story.model).toMatchObject({ listed: [2], selected: 2 });
    story.expectExact(SearchText.make({ ...search, files: [2] }));
    story.resolve(SearchText, answer('retry', []));
    expect(story.model).toMatchObject({ listed: [], selection: [2] });

    story.send(ReviewMessage.ClearedSelection());
    story.expectExact(SearchText.make({ ...search, files: [0, 1, 2, 3] }));
    story.resolve(SearchText, answer('retry', [foundLine(1, 3), foundLine(3, 1)]));
    expect(story.model).toMatchObject({ listed: [1, 3], selection: [] });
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
    scene.click('Show all');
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
    story.send(ReviewMessage.PressedSearch({ again: false }));
    story.send(ReviewMessage.TypedQuery({ query: 'retry' }));
    story.send(ReviewMessage.ClickedFile({ index: 2 }));
    story.expectExact(SearchText.make({ ...search, files: [0, 1, 2, 3] }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3), foundLine(2, 1)]));
    expect(story.model).toMatchObject({ listed: [0, 2], selected: 2, selection: [] });
  }),
);

it.effect('going to a selected file without a match ends the search, not the selection', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.ToggledFiles({ files: [0, 1] }));
    story.send(ReviewMessage.PressedSearch({ again: false }));
    story.send(ReviewMessage.TypedQuery({ query: 'retry' }));
    story.resolve(SearchText, answer('retry', [foundLine(0, 3)]));
    story.send(ReviewMessage.PickedFile({ index: 1 }));
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ query: '', listed: [0, 1], selected: 1 });
  }),
);

it.effect('one file alone gives way from its place, also when the list leaves it out', () =>
  Effect.gen(function* () {
    const story = yield* startWithFour();

    story.send(ReviewMessage.PickedOnly({ index: 2 }));
    story.send(ReviewMessage.PickedChoices({ changes: { hide: 'b/one.ts' } }));
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: 'b/one.ts' } }));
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
    story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: 'a/one.ts' } }));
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
      story.resolve(SaveChoices, ReviewMessage.SavedChoices({ changes: { hide: 'docs/' } }));
      expect(story.model).toMatchObject({ listed: [0] });

      // The filter leaves it out.
      story.send(ReviewMessage.TypedOnly({ patterns: '*.test.ts' }));
      expect(story.model).toMatchObject({ listed: [1] });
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
