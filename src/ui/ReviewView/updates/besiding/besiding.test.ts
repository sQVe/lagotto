import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { HtmlScene } from 'effect/ui/html/testing';
import { Locator, Story } from 'effect/ui/testing';
import { expect } from 'vitest';

import { loaded } from '../../../../../tests/reviewStories.ts';
import { ResizePanel } from '../../../../kit/controls/resizer.ts';
import { DividePanes, PaneKeys } from '../../../beside/paneKeys.ts';
import { CommandMenu } from '../../../CommandMenu/CommandMenu.ts';
import {
  CopyComments,
  EnterBeside,
  FocusDiff,
  WaitForDeleted,
  WaitForNotice,
} from '../../browser.ts';
import { ReviewMessage } from '../../definition.ts';
import { NoteCopy, ReadCommentCode, ReadReview, SaveComments, SaveMarks } from '../../host.ts';
import { ReviewViewNoDeps } from '../../ReviewView.ts';

const comment = {
  kind: 'lines' as const,
  id: 'a',
  index: 1,
  text: 'Why?',
  lines: { old: [], new: [[3, 3] as const] },
  under: 'new' as const,
};

const file = { kind: 'file', index: 1 };
const moved = ReviewMessage.MovedFocus();

const start = Effect.map(Story.make(ReviewViewNoDeps, {}), (story) =>
  story
    .resolve(ReadReview, loaded)
    .send(ReviewMessage.ChangedComment({ comment }))
    .resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] })),
);

it.effect('writing a review comment leaves the diff alone and editing reuses its id', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const review = { kind: 'review' as const, id: 'r', text: 'Good change.' };

    story.send(ReviewMessage.StartedReviewComment({ id: 'r' }));

    expect(story.model).toMatchObject({
      selected: 0,
      sequence: 0,
      beside: { open: true, place: { kind: 'comments', editing: 'r' } },
    });

    story
      .send(ReviewMessage.ChangedComment({ comment: review }))
      .resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));

    story.send(ReviewMessage.EndedReviewComment({ id: 'r', focus: false }));
    story.send(ReviewMessage.ClickedComment({ id: 'r' }));

    expect(story.model).toMatchObject({
      selected: 0,
      sequence: 0,
      beside: { place: { editing: 'r' } },
    });

    story.send(ReviewMessage.ChoseComment({ id: 'a' }));
    expect(story.model).toMatchObject({ beside: { place: { at: 'a', editing: 'r' } } });
    story.send(ReviewMessage.StartedReviewComment({ id: 'another' }));
    story.send(ReviewMessage.EndedReviewComment({ id: 'r', focus: false }));

    expect(story.model).toMatchObject({
      beside: { place: { editing: 'another' } },
      comments: [comment, review],
    });
  }),
);

it.effect('a late attachment cannot restore a deleted review comment', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const review = { kind: 'review' as const, id: 'r', text: 'Proof' };
    const saved = ReviewMessage.SavedComments({ saved: [] });

    story.send(ReviewMessage.ChangedComment({ comment: review })).resolve(SaveComments, saved);

    story
      .send(ReviewMessage.RemovedComment({ id: 'r' }))
      .resolve(SaveComments, saved)
      .resolve(EnterBeside, moved);

    story.send(ReviewMessage.ChangedComment({ comment: { ...review, text: 'Proof with a file' } }));
    expect(story.model).toMatchObject({ comments: [comment] });
    story.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
  }),
);

it.effect('a click on a comment moves the diff, and Back undoes that', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ChoseComment({ id: 'a' }));
    expect(story.model).toMatchObject({ selected: 0, sequence: 0 });

    story.send(ReviewMessage.ClickedComment({ id: 'a' }));

    expect(story.model).toMatchObject({
      selected: 1,
      act: 'leave',
      line: { side: 'right', line: 3 },
      beside: { open: true, place: { kind: 'comments' } },
    });

    // Again, as in a double-click, which must not take two steps back.
    story.send(ReviewMessage.PressedShowInDiff());
    expect(story.model).toMatchObject({ act: 'line', beside: { back: [{ kind: 'diff' }] } });

    story.send(ReviewMessage.WentBack()).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      selected: 0,
      act: 'return',
      beside: { open: true, place: { kind: 'comments' }, back: [] },
    });
  }),
);

it.effect('return from a file comment only takes one step, even after a double click', () =>
  Effect.gen(function* () {
    const story = yield* Story.make(ReviewViewNoDeps, {});
    const note = { kind: 'file' as const, index: 1, id: 'file', text: 'Split this file.' };

    story.resolve(
      ReadReview,
      ReviewMessage.LoadedReview({ ...loaded, comments: { shown: [note] } }),
    );

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.PressedShowInDiff());

    expect(story.model).toMatchObject({
      selected: 1,
      act: 'leaveNote',
      beside: { place: { at: 'file' } },
    });

    story.send(ReviewMessage.PressedShowInDiff());
    expect(story.model).toMatchObject({ act: 'showNote', beside: { back: [{ kind: 'diff' }] } });
    story.send(ReviewMessage.WentBack()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ selected: 0, act: 'return', beside: { back: [] } });
  }),
);

it.effect('Enter in the area moves the diff to that line, and Back undoes that', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ selected: 0, sequence: 0 });

    story.send(ReviewMessage.LocatedBeside({ index: 1, line: 3 }));

    expect(story.model).toMatchObject({
      selected: 1,
      act: 'leave',
      line: { side: 'right', line: 3 },
      beside: { open: true, place: file },
    });

    // Again, as in a double press, which must not take two steps back.
    story.send(ReviewMessage.LocatedBeside({ index: 1, line: 3 }));
    expect(story.model).toMatchObject({ act: 'line', beside: { back: [{ kind: 'diff' }] } });

    story.send(ReviewMessage.WentBack()).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      selected: 0,
      act: 'return',
      beside: { open: true, place: file, back: [] },
    });
  }),
);

it.effect('the key for the area opens the comments when nothing was open', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { open: true, place: { kind: 'comments' } } });
  }),
);

it.effect('the diff goes back from anywhere, and the area stays as it is', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ClickedComment({ id: 'a' }));
    story.send(ReviewMessage.WentBackInDiff());

    const back = { selected: 0, act: 'return', beside: { place: { kind: 'comments' }, back: [] } };

    expect(story.model).toMatchObject(back);
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject(back);
  }),
);

it.effect('Back in the area first undoes going to an end of its file', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.WentToEndBeside({ direction: 1 }));
    expect(story.model).toMatchObject({ beside: { act: 'leaveForEnd', target: 1 } });

    story.send(ReviewMessage.WentBack());
    expect(story.model).toMatchObject({ beside: { act: 'return', place: file } });

    story.send(ReviewMessage.WentBack()).resolve(EnterBeside, moved);
    expect(story.model).toMatchObject({ beside: { place: { kind: 'comments' } } });
  }),
);

it.effect('once the area is closed, the diff goes back past what opened there since', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ShowedComments()).resolve(EnterBeside, moved);
    story.send(ReviewMessage.ClickedComment({ id: 'a' }));
    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.WentBackInDiff());
    expect(story.model).toMatchObject({ selected: 1 });

    story.send(ReviewMessage.ClosedBeside()).resolve(FocusDiff, ReviewMessage.FocusedDiff());
    story.send(ReviewMessage.WentBackInDiff());

    expect(story.model).toMatchObject({
      selected: 0,
      act: 'return',
      beside: { open: false, place: file, back: [{ kind: 'comments' }] },
    });
  }),
);

it.effect('the key for the area hides it, and shows it again with what it had', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.PressedBeside());
    story.resolve(FocusDiff, ReviewMessage.FocusedDiff());
    expect(story.model).toMatchObject({ beside: { open: false } });

    story.send(ReviewMessage.PressedBeside()).resolve(EnterBeside, moved);

    expect(story.model).toMatchObject({
      beside: { open: true, place: { kind: 'file', index: 1 } },
    });
  }),
);

it.effect('pressing the edge of the area does not move the focus there', () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ReviewViewNoDeps, {});

    scene.resolve(ReadReview, loaded).expectMount(ResizePanel({}));
    scene.childEmit(CommandMenu, { _tag: 'PickedHotkey', id: 'beside' });
    scene.resolve(EnterBeside, moved);
    scene.expectMount(PaneKeys({})).expectMount(DividePanes({ share: 3 }));

    scene.fire(Locator.className('besideEdge'), 'mousedown').expectIgnored();
    scene.expectDefaultPrevented();
  }),
);

it.effect('a comment whose file is gone moves nothing, and can be deleted and brought back', () =>
  Effect.gen(function* () {
    const story = yield* start;
    const gone = { ...comment, id: 'gone', index: -1, path: 'gone.ts' };
    const saved = ReviewMessage.SavedComments({ saved: [] });

    story.send(ReviewMessage.ChangedComment({ comment: gone })).resolve(SaveComments, saved);
    story.send(ReviewMessage.ClickedComment({ id: 'gone' }));
    expect(story.model).toMatchObject({ selected: 0, sequence: 0, beside: { back: [] } });

    story.send(ReviewMessage.RemovedComment({ id: 'gone' }));
    story.resolve(SaveComments, saved).resolve(EnterBeside, moved);
    story.resolve(WaitForDeleted, ReviewMessage.PassedDeleted());
    expect(story.model).toMatchObject({ comments: [comment] });

    story.send(ReviewMessage.PickedUndo()).resolve(SaveComments, saved);
    expect(story.model).toMatchObject({ comments: [comment, gone] });
  }),
);

it.effect('copies nothing when newer changes load meanwhile', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedCopyComments());
    story.resolve(ReadCommentCode, ReviewMessage.ReadCode({ version: 4, code: [] }));
    expect(story.model).toMatchObject({ copyFailed: true });
    story.resolve(WaitForNotice, ReviewMessage.CompletedNotice());
  }),
);

it.effect('marking a file beside the diff leaves the diff at its own file', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.ToggledViewed({ index: 1, aside: true }));
    story.resolve(SaveMarks, ReviewMessage.SavedMarks({ marks: [{ index: 1, viewed: true }] }));
    expect(story.model).toMatchObject({ viewed: [1], selected: 0, sequence: 0 });
  }),
);

it.effect('the menu of the file beside the diff turns only that one', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.OpenedBeside({ index: 1 })).resolve(EnterBeside, moved);
    story.send(ReviewMessage.TurnedViewBeside({ index: 1 }));
    expect(story.model).toMatchObject({ sequence: 0, beside: { act: 'turnView', target: 1 } });

    story.send(ReviewMessage.TurnedWholeBeside({ index: 1 }));
    expect(story.model).toMatchObject({ sequence: 0, beside: { act: 'turnWhole', target: 1 } });
  }),
);

it.effect('a copy reads the code of the comments first', () =>
  Effect.gen(function* () {
    const story = yield* start;

    story.send(ReviewMessage.PressedCopyComments());
    story.expectExact(ReadCommentCode.make({ version: 0, comments: [comment] }));

    const code = [{ id: 'a', code: { old: [], new: [['lockfileVersion: 9']] } }];

    story.resolve(ReadCommentCode, ReviewMessage.ReadCode({ version: 0, code }));

    const text = [
      '# Review comments on `topic` (against `main`)',
      '## 1. `pnpm-lock.yaml:3`',
      '```yaml\nlockfileVersion: 9\n```',
      '> Why?\n',
    ].join('\n\n');

    const copied = { version: 0, comments: [{ id: 'a', text: 'Why?' }] };

    story.expectExact(CopyComments.make({ text, ...copied }));

    // What is written while the clipboard is slow was not copied.
    story
      .keepPending(CopyComments)
      .send(ReviewMessage.ChangedComment({ comment: { ...comment, text: 'Why not?' } }))
      .resolve(SaveComments, ReviewMessage.SavedComments({ saved: [] }));

    story
      .resolve(CopyComments, ReviewMessage.CopiedComments(copied))
      .expectExact(WaitForNotice.make({}), NoteCopy.make(copied))
      .resolve(NoteCopy, ReviewMessage.NotedCopy())
      .resolve(WaitForNotice, ReviewMessage.CompletedNotice());
  }),
);
