import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlCommand } from 'effect/ui/html';
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../tests/reviewStories.ts';
import { noFile } from '../../../core/review.ts';
import { ResizePanel } from '../../../kit/controls/resizer.ts';
import { DividePanes, PaneKeys } from '../../beside/paneKeys.ts';
import { CommandMenu } from '../../CommandMenu/CommandMenu.ts';
import { commands, commentsName, hotkey } from '../../commands.ts';
import { DiffView } from '../../DiffView/DiffView.ts';
import { EnterBeside, FocusDiff, LeaveComments, WaitForDeleted } from '../browser.ts';
import { ReviewMessage } from '../definition.ts';
import { ReadAgain, ReadReview, SaveComments } from '../host.ts';
import { pageCloses, ReviewViewNoDeps } from '../ReviewView.ts';

const comment = {
  kind: 'lines' as const,
  id: 'a',
  index: 0,
  text: 'Why?',
  lines: { old: [], new: [[3, 3] as const] },
  under: 'new' as const,
};

const saveComment = (text: string) => SaveComments.make({ comments: [{ ...comment, text }] });

const [{ ctrl = false, meta = false } = {}] = hotkey(commands.undoDelete, undefined);

const button = (name: string) => HtmlLocator.role('button', { name });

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

it.effect('sends the last text when the page closes during a save', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'ChangedComment', comment: { ...comment, text: 'W' } });
    scene.keepPending(SaveComments);
    scene.childEmit(DiffView, { _tag: 'ChangedComment', comment });
    scene.expectExact(saveComment('W'));

    scene.fireCustomEvent(pageCloses);
    scene.expectExact(saveComment('W'), saveComment('Why?'));
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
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
    scene.expectExact(saveComment(''), WaitForDeleted.make({}));
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(Locator.text('Comment deleted.')).toExist();

    scene.click(HtmlLocator.role('button', { name: 'Undo' }));
    scene.expectExact(WaitForDeleted.make({}), saveComment('Why?'), FocusDiff);
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
    scene.resolve(SaveComments, ReviewMessage.SavedComments());
    scene.expect(HtmlLocator.role('button', { name: 'Undo' })).toBeAbsent();
  }),
);

it.effect('deletes all comments, and brings them back before the one deleted earlier', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const earlier = { ...comment, id: 'b', text: 'Earlier' };
    const gone = { kind: 'file' as const, id: 'g', index: noFile, text: 'Gone' };
    const shown = [comment, earlier, { ...gone, path: 'old.ts' }];
    const saved = ReviewMessage.SavedComments();
    const undo = HtmlLocator.role('button', { name: 'Undo' });

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, comments: { shown } }));
    scene.expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'DroppedComment', comment: earlier });
    scene.resolve(SaveComments, saved);

    scene.childEmit(CommandMenu, { _tag: 'PickedDeleteComments' });
    scene.resolve(LeaveComments, ReviewMessage.RemovedComments({ version: 0 }));

    const emptied = [
      { ...comment, text: '' },
      { ...gone, text: '' },
    ];

    scene.expectExact(SaveComments.make({ comments: emptied }), WaitForDeleted.make({}));
    scene.resolve(SaveComments, saved);
    scene.expect(Locator.text('3 comments deleted.')).toExist();

    scene.click(undo);

    scene.expectExact(WaitForDeleted.make({}), SaveComments.make({ comments: [comment, gone] }));

    scene.resolve(SaveComments, saved);
    scene.expect(Locator.text('Comment deleted.')).toExist();

    scene.click(undo);

    scene.expectExact(
      WaitForDeleted.make({}),
      SaveComments.make({ comments: [earlier] }),
      FocusDiff,
    );

    scene.resolve(SaveComments, saved).resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
    scene.expect(undo).toBeAbsent();
  }),
);

it.effect.each([
  ['u', {}],
  ['z', { ctrl, meta }],
] as const)('%s brings back a deleted comment, but not in a text field', ([key, held]) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const comments = { shown: [comment] };
    const saved = ReviewMessage.SavedComments();

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, comments }));
    scene.expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'DroppedComment', comment });
    scene.resolve(SaveComments, saved);
    scene.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());

    scene.fireDocument('keydown', { key, ...held, editable: true }).expectIgnored();
    scene.fireDocument('keydown', { key, ...held }).expectHandled();
    scene.expectExact(SaveComments.make({ comments: [comment] }));
    scene.resolve(SaveComments, saved);
  }),
);

it.effect('deletes no comments when newer changes load meanwhile', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const comments = { shown: [comment] };

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, comments }));
    scene.expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedDeleteComments' });
    scene.resolve(LeaveComments, ReviewMessage.RemovedComments({ version: 4 }));
    scene.expect(button(commentsName + ', 1 comment')).toExist();
  }),
);

it.effect('lists what each comment is about, and deletes those outside the diff', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    const shown = [
      comment,
      { kind: 'review' as const, id: 'r', text: 'Good split.' },
      { kind: 'file' as const, id: 'f', index: 0, text: 'Move this.' },
      { kind: 'file' as const, id: 'g', index: noFile, path: 'src/old.ts', text: 'Keep this.' },
    ];

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, comments: { shown } }));
    scene.expectMount(ResizePanel({}));
    scene.click(button(commentsName + ', 4 comments'));
    scene.resolve(EnterBeside, ReviewMessage.MovedFocus());
    scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 3 }));

    scene.expect(button('Comment on whole review')).toExist();
    scene.expect(button('Good split., Whole review')).toExist();
    scene.expect(button('Move this., one.ts, whole file')).toExist();
    scene.expect(button('Keep this., src/old.ts, whole file, no longer in the review')).toExist();
    scene.expect(button('Delete comment')).toHaveCount(3);
  }),
);

it.effect(
  'a file comment follows the requested file or the selection, and ignores a missing file',
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});
      story.resolve(ReadReview, loaded);
      const initial = story.model;
      story.send(ReviewMessage.PressedFileComment({ index: 99 }));
      expect(story.model).toBe(initial);

      story
        .send(ReviewMessage.RequestedFileComment({ index: 1 }))
        .resolve(HtmlCommand.WaitForPaint, undefined);

      expect(story.model).toMatchObject({
        selected: 1,
        target: 1,
        act: 'fileComment',
        sequence: 1,
      });

      story.send(ReviewMessage.RequestedLoad()).keepPending(ReadAgain);
      story.send(ReviewMessage.PressedFileComment({ index: undefined }));

      expect(story.model).toMatchObject({
        selected: 1,
        target: 1,
        act: 'fileComment',
        sequence: 2,
        load: { step: 'reading', version: 2 },
      });

      story.expectExact(ReadAgain.make({ version: 2, folder: loaded.review.folder }));
      story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 2, message: 'Unavailable' }));
    }),
);
