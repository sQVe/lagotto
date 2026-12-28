import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import {
  choices,
  loaded,
  marks,
  pick,
  review,
  saved,
  spacedReview,
} from '../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { ActionMenu } from '../../ActionMenu.ts';
import { DiffView } from '../../DiffView/DiffView.ts';
import { CopyBranch, FocusSetting, OpenFileMenu, WaitForNotice } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { OpenInEditor, ReadReview, SaveChoices } from '../host.ts';
import { ReviewViewNoDeps } from '../ReviewView.ts';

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

    const chosen = { ...choices('kind'), rendered: markdown === 'rendered' };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({
        comments: { shown: [] },
        repositories: [],
        review: { ...review, files },
        marks,
        choices: chosen,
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

it.effect('shows the source or the preview of a file from its menu', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.TurnedView({ index: 1 }));

    expect(story.model).toMatchObject({ selected: 0, act: 'turnView', target: 1, sequence: 1 });
  }),
);

it.effect('remembers how much a file shows, for its menus', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded);
    const files = [{ index: 1, shown: 'whole' as const, view: 'source' as const, opened: [] }];

    story.send(ReviewMessage.ChangedShown({ files }));

    expect(story.model).toMatchObject({ shown: [null, 'whole'], views: [null, 'source'] });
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

it.effect('copies the branch from the command menu', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.CopiedBranch());
    story.expectExact(CopyBranch.make({ branch: 'topic' }));
    story.resolve(CopyBranch, ReviewMessage.FailedCopy());
    expect(story.model).toMatchObject({ copyFailed: true });
    story.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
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

it.effect('opens the menu of the current file, and none for a file that a filter leaves out', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(ReadReview, loaded).send(ReviewMessage.PressedFileComment({ index: 1 }));
    story.send(ReviewMessage.RequestedFileMenu()).resolve(HtmlCommand.WaitForPaint, undefined);
    story.expectExact(OpenFileMenu.make({ index: 1 }));
    story.resolve(OpenFileMenu, ReviewMessage.MovedFocus());
    story.send(ReviewMessage.TypedQuery({ query: 'nothing has this name' }));
    story.send(ReviewMessage.PressedFileMenu()).expectNone();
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
      expect(story.model).toMatchObject({ settings: { open: true, page: 'diff' } });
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
