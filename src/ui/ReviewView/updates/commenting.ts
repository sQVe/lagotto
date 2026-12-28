import { HtmlCommand } from 'effect/ui/html';

import type { ShownComment } from '../../../core/review.ts';
import { changeComment, dropComments, failSave, finishSave, undoDelete } from '../../comments.ts';
import { EnterBeside, FocusDiff, LeaveComments, WaitForDeleted } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { moveTo, goInto, stayPlaced } from '../moving.ts';
import { saveComments, searchesAfter } from '../sending.ts';
import { afterSave, refuseLoad, startOver } from '../versions/loading.ts';

type Shown = typeof ShownComment.Type;

const countDeleted = ({ deletedComments }: Ready) =>
  deletedComments.flatMap(({ comments }) => comments).length;

const drop = (before: Ready, comments: readonly Shown[]) => {
  const { model, saving } = saveComments(dropComments(before, comments));
  const count = countDeleted(model) - countDeleted(before);
  const notice = count > 0 ? [WaitForDeleted.make({})] : [];

  return {
    model: { ...model, justDeleted: before.justDeleted + count },
    run: [...saving, ...notice],
  };
};

/** Writes, deletes and saves comments. */
export const commentingUpdates = {
  RequestedFileComment: ReviewDefinition.update('RequestedFileComment', (context, { index }) =>
    context
      .set(context.model)
      .run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedFileComment({ index }))),
  ),
  PressedFileComment: ReviewDefinition.update('PressedFileComment', (context, { index }) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const target = index ?? model.selected;

    if (!model.review.files[target]) {
      return model;
    }

    const next = startOver({ ...goInto(model, target), act: 'fileComment' });

    return context.set(next.model).run(...next.run, ...searchesAfter(model, next.model));
  }),
  RequestedComment: ReviewDefinition.update('RequestedComment', (context) =>
    context.set(context.model).run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedComment())),
  ),
  PressedComment: ReviewDefinition.update('PressedComment', (context) => {
    const { model } = context;

    if (model.state !== 'ready') {
      return model;
    }

    const next = startOver(stayPlaced(model, moveTo(model, 'comment', model.selected)));

    return context.set(next.model).run(...next.run);
  }),
  ChangedComment: ReviewDefinition.update('ChangedComment', (context, { comment }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    // A file can finish attaching after the reader deleted its comment from the list.
    const deleted = context.model.deletedComments;

    if (
      comment.kind === 'review' &&
      deleted.some(({ comments }) => comments.some(({ id }) => id === comment.id))
    ) {
      return context.model;
    }

    const { model, saving } = saveComments(changeComment(context.model, comment));

    return context.set(model).run(...saving);
  }),
  DroppedComment: ReviewDefinition.update('DroppedComment', (context, { comment }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, run } = drop(context.model, [comment]);

    return context.set(model).run(...run);
  }),
  RemovedComment: ReviewDefinition.update('RemovedComment', (context, { id }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const comment = context.model.comments.find((one) => one.id === id);

    if (!comment) {
      return context.model;
    }

    const { model, run } = drop(context.model, [comment]);

    // The button that had the focus is gone.
    return context.set(model).run(...run, EnterBeside.make({}));
  }),
  RequestedRemoval: ReviewDefinition.update('RequestedRemoval', (context) =>
    context.model.state === 'ready'
      ? context.set(context.model).run(LeaveComments.make({ version: context.model.version }))
      : context.model,
  ),
  RemovedComments: ReviewDefinition.update('RemovedComments', (context, { version }) => {
    // Newer changes can bring the comments of another branch.
    if (context.model.state !== 'ready' || context.model.version !== version) {
      return context.model;
    }

    const { model, run } = drop(context.model, context.model.comments);

    return context.set(model).run(...run);
  }),
  PressedUndoDelete: ReviewDefinition.update('PressedUndoDelete', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, saving } = saveComments(undoDelete(context.model));
    const count = countDeleted(context.model) - countDeleted(model);
    const justDeleted = Math.max(0, model.justDeleted - count);
    // The button is gone then.
    const focus = model.justDeleted > 0 && justDeleted === 0 ? [FocusDiff.make({})] : [];

    return context.set({ ...model, justDeleted }).run(...saving, ...focus);
  }),
  ClosedDeleted: ReviewDefinition.update('ClosedDeleted', (context) =>
    context.model.state === 'ready'
      ? context.set({ ...context.model, justDeleted: 0 }).run(FocusDiff.make({}))
      : context.model,
  ),
  PassedDeleted: ReviewDefinition.update('PassedDeleted', ({ model }) =>
    model.state === 'ready' ? { ...model, justDeleted: 0 } : model,
  ),
  SavedComments: ReviewDefinition.update('SavedComments', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, saving } = saveComments(finishSave(context.model));

    const next = afterSave(model);

    return context.set(next.model).run(...saving, ...next.run);
  }),
  FailedComments: ReviewDefinition.update('FailedComments', (context, { comments, message }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const hasNewer = context.model.unsavedComments.length > 0;
    const failed = failSave(context.model, comments, message);

    // The same text would fail again, so that waits for the next change.
    if (hasNewer) {
      const { model, saving } = saveComments(failed);

      return context.set(model).run(...saving);
    }

    const refused = refuseLoad(failed);

    return context.set(refused.model).run(...refused.run);
  }),
  ClosedPage: ReviewDefinition.update('ClosedPage', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    // A page that closes cannot wait for the save before. The host does them in order.
    const { model, saving } = saveComments({ ...context.model, savingComments: false });

    return context.set(model).run(...saving);
  }),
  ClosedCommentsProblem: ReviewDefinition.update('ClosedCommentsProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, commentsProblem: undefined } : model,
  ),
};
