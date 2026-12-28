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
import { ReadAgain, ReadReview, SaveComments, UseVersion } from '../host.ts';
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

const removed = (ids: string[]) =>
  ReviewMessage.SavedComments({ saved: ids.map((id) => ({ id, target: id, text: null })) });

const [{ ctrl = false, meta = false } = {}] = hotkey(commands.undo, undefined);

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
    scene.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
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
    scene.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
    scene.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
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

    scene.expectExact(
      SaveComments.make({ comments: [{ ...comment, text: '', before: comment.text }] }),
      WaitForDeleted.make({}),
    );

    scene.resolve(SaveComments, removed([comment.id]));

    scene.expect(Locator.text('Comment deleted.')).toExist();

    scene.click(HtmlLocator.role('button', { name: 'Undo' }));
    scene.expectExact(WaitForDeleted.make({}), saveComment('Why?'), FocusDiff);
    scene.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    scene.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
    scene.resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));
    scene.expect(HtmlLocator.role('button', { name: 'Undo' })).toBeAbsent();
  }),
);

it.effect('deletes all comments, and brings them back before the one deleted earlier', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const earlier = { ...comment, id: 'b', text: 'Earlier' };
    const gone = { kind: 'file' as const, id: 'g', index: noFile, text: 'Gone' };
    const shown = [comment, earlier, { ...gone, path: 'old.ts' }];
    const saved = ReviewMessage.SavedComments({ saved: [] });

    const undo = HtmlLocator.role('button', { name: 'Undo' });

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, comments: { shown } }));
    scene.expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'DroppedComment', comment: earlier });
    scene.resolve(SaveComments, removed(['b']));

    scene.childEmit(CommandMenu, { _tag: 'PickedDeleteComments' });
    scene.resolve(LeaveComments, ReviewMessage.RemovedComments({ version: 0 }));

    const emptied = [
      { ...comment, text: '', before: comment.text },
      { ...gone, text: '', before: gone.text },
    ];

    scene.expectExact(SaveComments.make({ comments: emptied }), WaitForDeleted.make({}));
    scene.resolve(SaveComments, removed(['a', 'g']));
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
    const saved = removed([comment.id]);

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, comments }));
    scene.expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'DroppedComment', comment });
    scene.resolve(SaveComments, saved);
    scene.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());

    scene.fireDocument('keydown', { key, ...held, editable: true }).expectIgnored();
    scene.fireDocument('keydown', { key, ...held }).expectHandled();
    scene.expectExact(SaveComments.make({ comments: [comment] }));

    scene.resolve(
      SaveComments,
      ReviewMessage.SavedComments({
        saved: [{ id: comment.id, target: comment.id, text: comment.text }],
      }),
    );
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

it.effect('keeps typing in the second comment through a retry, a queued save and close', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [comment] } }),
    );

    const type = (text: string) => ReviewMessage.ChangedComment({ comment: { ...comment, text } });
    story.send(type('One')).keepPending(SaveComments).send(type('Two'));

    expect(story.model).toMatchObject({
      confirmedComments: [{ id: 'a', target: 'a', text: 'Why?' }],
    });

    story.resolve(
      SaveComments,
      ReviewMessage.FailedComments({ comments: [{ ...comment, text: 'One' }], message: 'Offline' }),
    );

    story.keepPending(SaveComments).send(type('Three'));
    const saved = [{ id: 'a', target: 'b', text: 'Two' }];
    story.resolve(SaveComments, ReviewMessage.SavedComments({ saved }));

    story.expectExact(
      SaveComments.make({ comments: [{ ...comment, text: 'Three', target: 'b', before: 'Two' }] }),
    );

    story.keepPending(SaveComments).send(type('Four')).send(ReviewMessage.ClosedPage());

    story.expectExact(
      SaveComments.make({ comments: [{ ...comment, text: 'Three', target: 'b', before: 'Two' }] }),
      SaveComments.make({ comments: [{ ...comment, text: 'Four', target: 'b', before: 'Two' }] }),
    );

    expect(story.model).toMatchObject({
      comments: [{ ...comment, text: 'Four' }],
      commentNotice: 'This comment changed in another window. Both texts are kept.',
    });

    story
      .resolve(SaveComments, ReviewMessage.SavedComments({ saved }))
      .resolve(SaveComments, ReviewMessage.SavedComments({ saved }));
  }),
);

it.effect(
  'loads both texts while the review comment is open and keeps writing in the same one',
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});
      const original = { kind: 'review' as const, id: 'x', text: 'Old' };
      const mine = { ...original, text: 'Mine' };
      const other = { ...original, text: 'Other' };
      const changed = ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [original] } });

      story.resolve(ReadReview, changed);
      story.send(ReviewMessage.ClickedComment({ id: 'x' }));
      story.send(ReviewMessage.ChangedComment({ comment: mine }));

      story.resolve(
        SaveComments,
        ReviewMessage.SavedComments({ saved: [{ id: 'x', target: 'y', text: 'Mine' }] }),
      );

      const comments = { shown: [other, { ...mine, id: 'y' }] };

      const again = ReviewMessage.LoadedAgain({
        version: 1,
        review: loaded.review,
        marks: loaded.marks,
        comments,
      });

      story
        .send(ReviewMessage.RequestedLoad())
        .resolve(ReadAgain, again)
        .resolve(UseVersion, ReviewMessage.UsedVersion());

      expect(story.model).toMatchObject({
        beside: { place: { editing: 'x' } },
        comments: [{ text: 'Other' }, mine],
      });

      const next = { ...mine, text: 'Mine!' };

      story.send(ReviewMessage.ChangedComment({ comment: next, before: mine.text }));

      story.expectExact(
        SaveComments.make({ comments: [{ ...next, before: 'Mine', target: 'y' }] }),
      );

      story.resolve(
        SaveComments,
        ReviewMessage.SavedComments({ saved: [{ id: 'x', target: 'y', text: 'Mine!' }] }),
      );
    }),
);

it.effect('saves from the text still in the open review editor after a load', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const mine = { kind: 'review' as const, id: 'x', text: 'Mine' };
    const other = { ...mine, text: 'Theirs' };
    const initial = ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [mine] } });

    story.resolve(ReadReview, initial);
    story.send(ReviewMessage.ClickedComment({ id: mine.id }));

    const again = ReviewMessage.LoadedAgain({
      version: 1,
      review: loaded.review,
      marks: loaded.marks,
      comments: { shown: [other] },
    });

    story
      .send(ReviewMessage.RequestedLoad())
      .resolve(ReadAgain, again)
      .resolve(UseVersion, ReviewMessage.UsedVersion());

    expect(story.model).toMatchObject({ comments: [other], unsavedComments: [] });

    const next = { ...mine, text: 'Mine!' };

    story.send(ReviewMessage.ChangedComment({ comment: next, before: mine.text }));
    story.expectExact(SaveComments.make({ comments: [{ ...next, before: mine.text }] }));

    story.resolve(
      SaveComments,
      ReviewMessage.SavedComments({ saved: [{ id: 'x', target: 'y', text: next.text }] }),
    );
  }),
);

it.effect('offers neither undo key after a refused delete', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
    const comments = { shown: [comment] };
    const saved = [{ id: comment.id, target: comment.id, text: null, refused: true as const }];

    scene.resolve(ReadReview, ReviewMessage.LoadedReview({ ...loaded, comments }));
    scene.expectMount(ResizePanel({}));
    scene.childEmit(DiffView, { _tag: 'DroppedComment', comment });
    scene.resolve(SaveComments, ReviewMessage.SavedComments({ saved }));
    scene.expect(button('Undo')).toBeAbsent();
    scene.fireDocument('keydown', { key: 'u' }).expectHandled();
    scene.fireDocument('keydown', { key: 'z', ctrl, meta }).expectHandled();
    scene.expect(Locator.text('Nothing to take back')).toExist();
    scene.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
  }),
);

it.effect.each([comment, { kind: 'file' as const, id: 'a', text: 'Mine', index: 0 }])(
  'keeps the text behind an edit in an older $kind box across loads',
  (original) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});
      const mine = { ...original, text: 'Mine' };
      const other = { ...original, text: 'Theirs' };
      const initial = ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [mine] } });

      scene.resolve(ReadReview, initial).expectMount(ResizePanel({}));

      for (const version of [1, 2, 3]) {
        const shown = version === 3 ? [other, { ...mine, id: 'b', text: 'New' }] : [other];

        const again = ReviewMessage.LoadedAgain({
          version,
          review: loaded.review,
          marks: loaded.marks,
          comments: { shown },
        });

        scene.fireDocument('keydown', { key: 'r' }).expectHandled();
        scene.resolve(ReadAgain, again).resolve(UseVersion, ReviewMessage.UsedVersion());

        if (version === 1) {
          continue;
        }

        const before = version === 2 ? 'Mine' : 'Mine!';
        const next = { ...mine, text: before + '!' };
        const target = version === 2 ? {} : { target: 'b' };

        scene.childEmit(DiffView, { _tag: 'ChangedComment', comment: next, before });
        scene.expectExact(SaveComments.make({ comments: [{ ...next, before, ...target }] }));

        const saved = [{ id: 'a', target: version === 2 ? 'b' : 'c', text: next.text }];
        scene.resolve(SaveComments, ReviewMessage.SavedComments({ saved }));
      }
    }),
);

it.effect.each(['changed', 'deleted'])(
  'closing a review draft shows what another window %s',
  (action) =>
    Effect.gen(function* () {
      const story = yield* Story.make(ReviewViewNoDeps, {});
      const mine = { kind: 'review' as const, id: 'x', text: 'Mine' };
      const shown = action === 'changed' ? [{ ...mine, text: 'Theirs' }] : [];
      const first = ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [mine] } });

      story.resolve(ReadReview, first);
      story.send(ReviewMessage.ClickedComment({ id: 'x' }));

      for (const version of [1, 2]) {
        const again = ReviewMessage.LoadedAgain({
          version,
          review: loaded.review,
          marks: loaded.marks,
          comments: { shown },
        });

        story
          .send(ReviewMessage.RequestedLoad())
          .resolve(ReadAgain, again)
          .resolve(UseVersion, ReviewMessage.UsedVersion());
      }

      story.send(ReviewMessage.EndedReviewComment({ id: 'x', focus: false }));
      expect(story.model).toMatchObject({ comments: shown, unsavedComments: [] });

      if (action === 'changed') {
        story.send(ReviewMessage.ClickedComment({ id: 'x' }));
        expect(story.model).toMatchObject({ comments: shown, beside: { place: { editing: 'x' } } });
      }
    }),
);

it.effect('keeps the notice from a save that the load waited for until the next load', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const mine = { ...comment, text: 'Mine' };
    const saved = [{ id: comment.id, target: 'b', text: mine.text }];
    const comments = { shown: [comment, { ...mine, id: 'b' }] };

    const again = ReviewMessage.LoadedAgain({
      version: 1,
      review: loaded.review,
      marks: loaded.marks,
      comments,
    });

    story.resolve(ReadReview, loaded);
    story.send(ReviewMessage.ChangedComment({ comment: mine }));
    story.keepPending(SaveComments).send(ReviewMessage.RequestedLoad());
    story.resolve(SaveComments, ReviewMessage.SavedComments({ saved }));
    story.resolve(ReadAgain, again).resolve(UseVersion, ReviewMessage.UsedVersion());

    expect(story.model).toMatchObject({
      commentNotice: 'This comment changed in another window. Both texts are kept.',
    });

    story.send(ReviewMessage.RequestedLoad());
    expect(story.model).toMatchObject({ commentNotice: undefined });
    story.resolve(ReadAgain, ReviewMessage.FailedLoad({ version: 2, message: 'Unavailable' }));
  }),
);
