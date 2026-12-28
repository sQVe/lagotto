import { HtmlCommand } from 'effect/ui/html';

import { plural } from '../../../kit/plural.ts';
import {
  actBeside,
  chooseComment,
  chosenComment,
  commentFrom,
  goBack,
  hasLeft,
  leaveDiff,
  leaveForEndBeside,
  returnFromEnd,
  listComments,
  returnToPlace,
  setShare,
  showBeside,
  spotOf,
  stepBehind,
  turnShare,
  undoStep,
} from '../../beside/beside.ts';
import type { Beside } from '../../beside/beside.ts';
import { commentText } from '../../beside/commentText.ts';
import { toSave } from '../../comments.ts';
import { giveWay } from '../../fileSelection.ts';
import {
  CopyComments,
  EnterBeside,
  FocusDiff,
  MoveToArea,
  NewReviewComment,
  ReadPointed,
  WaitForNotice,
} from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { NoteCopy, ReadCommentCode } from '../host.ts';
import { moveDiff, goInto } from '../moving.ts';
import { searchesAfter, tell } from '../sending.ts';
import { startOver } from '../versions/loading.ts';
import { readShown } from './openingUnchanged.ts';

const withBeside = (model: Ready, change: (beside: Beside) => Beside): Ready => ({
  ...model,
  beside: change(model.beside),
});

/** An Enter in the search that waits for its answer goes with the search, and so does its way back. */
const hideBeside = (model: Ready): Ready => ({
  ...withBeside(model, (beside) => ({ ...beside, open: false })),
  waits: undefined,
  returns: false,
});

/** The comments open at the file that the reader is in, until they choose another one. */
export const openAtFile = (model: Ready): Ready => {
  const { place } = model.beside;
  const { order, selected } = model;

  if (place.kind !== 'comments' || place.at !== undefined) {
    return model;
  }

  const near = commentFrom(listComments(model.comments, order), order, selected);

  return near ? withBeside(model, (beside) => chooseComment(beside, near.id)) : model;
};

/** Goes back to where the reader was in the diff. */
const returnDiff = (model: Ready, index: number): Ready => ({
  ...goInto(giveWay(withBeside(model, undoStep), index), index),
  act: 'return',
  atMatch: false,
});

const editReview = (model: Ready, id: string): Ready => {
  const place = { kind: 'comments', at: id, editing: id } as const;

  return withBeside({ ...model, hasReviewEditor: true }, (beside) => ({
    ...showBeside(beside, place),
    place,
  }));
};

/** Goes to the chosen comment. `by` says what moved the diff, so that Back undoes it all at once. */
export const showComment = (model: Ready, by?: string): Ready => {
  const comment = chosenComment(model.beside, listComments(model.comments, model.order));

  if (comment?.kind === 'review') {
    return editReview(model, comment.id);
  }

  if (comment?.kind === 'file' && model.review.files[comment.index]) {
    const next = goInto(model, comment.index);
    const { selected } = model;
    const beside = chooseComment(model.beside, comment.id);

    const moved = by ?? comment.id;

    if (hasLeft(beside, moved)) {
      return { ...next, beside, act: 'showNote' };
    }

    return { ...next, act: 'leaveNote', beside: leaveDiff(beside, selected, moved) };
  }

  // A comment can outlive its file.
  return comment?.kind === 'lines' && model.review.files[comment.index]
    ? moveDiff(model, comment.index, spotOf(comment), by ?? comment.id)
    : model;
};

/** Opens, moves and closes what is beside the diff. */
export const besidingUpdates = {
  PressedBeside: ReviewDefinition.update('PressedBeside', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    if (model.beside.open) {
      return context.set(hideBeside(model)).run(FocusDiff.make({}));
    }

    const next = openAtFile(withBeside(model, (beside) => showBeside(beside, beside.place)));

    return context.set(next).run(...readShown(next), EnterBeside.make({}));
  }),
  ClosedBeside: ReviewDefinition.update('ClosedBeside', (context) =>
    context.model.state === 'ready'
      ? context.set(hideBeside(context.model)).run(FocusDiff.make({}))
      : context.model,
  ),
  UncoveredDiff: ReviewDefinition.update('UncoveredDiff', ({ model }) =>
    model.state === 'ready' ? hideBeside(model) : model,
  ),
  WentBack: ReviewDefinition.update('WentBack', (context) => {
    const { model } = context;

    if (model.state === 'ready' && model.beside.ends > 0) {
      return withBeside(model, returnFromEnd);
    }

    const last = model.state === 'ready' ? model.beside.back.at(-1) : undefined;

    if (model.state !== 'ready' || !last) {
      return model;
    }

    const next = last.kind === 'diff' ? returnDiff(model, last.index) : withBeside(model, goBack);

    return context
      .set(next)
      .run(...searchesAfter(model, next), ...readShown(next), EnterBeside.make({}));
  }),
  WentBackInDiff: ReviewDefinition.update('WentBackInDiff', (context) => {
    const { model } = context;
    const step = model.state === 'ready' ? stepBehind(model.beside) : undefined;

    if (model.state !== 'ready' || !step) {
      return model;
    }

    const next = returnDiff(model, step.index);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  ReturnedBeside: ReviewDefinition.update('ReturnedBeside', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const next = withBeside(context.model, returnToPlace);

    return context.set(next).run(...readShown(next), EnterBeside.make({}));
  }),
  PickedReviewComment: ReviewDefinition.update('PickedReviewComment', (context) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.RequestedReviewComment())),
  ),
  RequestedReviewComment: ReviewDefinition.update('RequestedReviewComment', (context) =>
    context.model.state === 'ready'
      ? context.set(context.model).run(NewReviewComment.make({}))
      : context.model,
  ),
  StartedReviewComment: ReviewDefinition.update('StartedReviewComment', (context, { id }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const next = startOver(editReview(context.model, id));

    return context.set(next.model).run(...next.run);
  }),
  EndedReviewComment: ReviewDefinition.update('EndedReviewComment', (context, { id, focus }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const { place } = model.beside;

    if (place.kind !== 'comments' || place.editing !== id) {
      return model;
    }

    const next = withBeside(model, (beside) => ({
      ...beside,
      place: { kind: 'comments', at: place.at },
    }));

    return focus ? context.set(next).run(EnterBeside.make({})) : next;
  }),
  ShowedComments: ReviewDefinition.update('ShowedComments', (context) =>
    context.model.state === 'ready'
      ? context
          .set(
            openAtFile(
              withBeside(context.model, (beside) =>
                showBeside(beside, { kind: 'comments', at: undefined }),
              ),
            ),
          )
          .run(EnterBeside.make({}))
      : context.model,
  ),
  RequestedOpenBeside: ReviewDefinition.update('RequestedOpenBeside', (context) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedOpenBeside())),
  ),
  PressedOpenBeside: ReviewDefinition.update('PressedOpenBeside', (context) =>
    context.set(context.model).run(ReadPointed.make({})),
  ),
  OpenedBeside: ReviewDefinition.update('OpenedBeside', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const wanted = index ?? model.selected;

    return model.review.files[wanted]
      ? context
          .set(withBeside(model, (beside) => showBeside(beside, { kind: 'file', index: wanted })))
          .run(EnterBeside.make({}))
      : model;
  }),
  ChoseComment: ReviewDefinition.update('ChoseComment', ({ model }, { id }) =>
    model.state === 'ready' ? withBeside(model, (beside) => chooseComment(beside, id)) : model,
  ),
  PressedShowInDiff: ReviewDefinition.update('PressedShowInDiff', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    if (model.beside.place.kind === 'file') {
      return withBeside(model, (beside) => actBeside(beside, 'locate', -1));
    }

    const next = showComment(model);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  ClickedComment: ReviewDefinition.update('ClickedComment', (context, { id }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = showComment(withBeside(model, (beside) => chooseComment(beside, id)));

    return context.set(next).run(...searchesAfter(model, next));
  }),
  LocatedBeside: ReviewDefinition.update('LocatedBeside', (context, { index, line }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = moveDiff(model, index, { side: 'right', line }, index + ':' + line);

    return context.set(next).run(...searchesAfter(model, next));
  }),
  SteppedBeside: ReviewDefinition.update('SteppedBeside', ({ model }, { direction }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'step', direction))
      : model,
  ),
  PressedHalfBeside: ReviewDefinition.update('PressedHalfBeside', ({ model }, { direction }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'half', direction))
      : model,
  ),
  WentToEndBeside: ReviewDefinition.update('WentToEndBeside', ({ model }, { direction }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => leaveForEndBeside(beside, direction))
      : model,
  ),
  TurnedWholeBeside: ReviewDefinition.update('TurnedWholeBeside', ({ model }, { index }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'turnWhole', index))
      : model,
  ),
  TurnedViewBeside: ReviewDefinition.update('TurnedViewBeside', ({ model }, { index }) =>
    model.state === 'ready'
      ? withBeside(model, (beside) => actBeside(beside, 'turnView', index))
      : model,
  ),
  ChangedShownBeside: ReviewDefinition.update('ChangedShownBeside', ({ model }, { file }) =>
    model.state === 'ready' ? { ...model, shownBeside: file } : model,
  ),
  CopiedBeside: ReviewDefinition.update('CopiedBeside', ({ model }) =>
    model.state === 'ready' ? withBeside(model, (beside) => actBeside(beside, 'copy', 0)) : model,
  ),
  RequestedCommentBeside: ReviewDefinition.update('RequestedCommentBeside', (context) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedCommentBeside())),
  ),
  PressedCommentBeside: ReviewDefinition.update('PressedCommentBeside', (context) => {
    const { model } = context;

    if (model.state !== 'ready' || model.beside.place.kind !== 'file') {
      return model;
    }

    const next = startOver(
      withBeside(model, (beside) => actBeside(beside, 'comment', model.selected)),
    );

    return context.set(next.model).run(...next.run);
  }),
  SetShare: ReviewDefinition.update('SetShare', ({ model }, { share }) =>
    model.state === 'ready' ? withBeside(model, (beside) => setShare(beside, share)) : model,
  ),
  PressedWidth: ReviewDefinition.update('PressedWidth', ({ model }) =>
    model.state === 'ready' && model.beside.open ? withBeside(model, turnShare) : model,
  ),
  MovedArea: ReviewDefinition.update('MovedArea', (context, { direction }) =>
    context.set(context.model).run(MoveToArea.make({ direction })),
  ),
  PressedCopyComments: ReviewDefinition.update('PressedCopyComments', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    if (model.comments.length === 0) {
      return context.set(tell(model, 'No comments to copy.')).run(WaitForNotice.make({}));
    }

    const comments = model.comments.map(toSave).filter((comment) => comment.kind === 'lines');

    return context
      .set({ ...model, copying: 'comments' })
      .run(ReadCommentCode.make({ version: model.version, comments }));
  }),
  ReadCode: ReviewDefinition.update('ReadCode', (context, { version, code: read }) => {
    const { model } = context;

    if (model.state !== 'ready' || model.copying !== 'comments') {
      return model;
    }

    // The code is that of the lines before, and the comments have moved.
    if (model.version !== version) {
      return context.set({ ...model, copyFailed: true }).run(WaitForNotice.make({}));
    }

    const code = new Map(read.map((one) => [one.id, one.code]));
    const comments = listComments(model.comments, model.order);
    const text = commentText(comments, { ...model.review, code });

    const targets = new Map(model.confirmedComments.map(({ id, target }) => [id, target]));

    const copied = model.comments.map(({ id, text: own }) => ({
      id: targets.get(id) ?? id,
      text: own,
    }));

    return context.set(model).run(CopyComments.make({ text, version, comments: copied }));
  }),
  CopiedComments: ReviewDefinition.update('CopiedComments', (context, { version, comments }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    return context
      .set({
        ...withBeside(model, (beside) => ({ ...beside, copied: true })),
        copyFailed: false,
        told: 'Copied ' + plural(comments.length, 'comment') + '.',
      })
      .run(WaitForNotice.make({}), NoteCopy.make({ version, comments }));
  }),
};
