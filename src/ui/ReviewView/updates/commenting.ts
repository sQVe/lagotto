import { HtmlCommand } from 'effect/ui/html';

import { changeComment, dropComment, failSave, finishSave, undoDelete } from '../../comments.ts';
import { FocusDiff } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import { afterSave, refuseLoad } from '../loading.ts';
import { moveTo } from '../moving.ts';
import { saveComments } from '../sending.ts';

/** Writes, deletes and saves comments. */
export const commentingUpdates = {
  RequestedComment: ReviewDefinition.update('RequestedComment', (context) =>
    context.set(context.model).run(HtmlCommand.waitForPaint(() => ReviewMessage.PressedComment())),
  ),
  PressedComment: ReviewDefinition.update('PressedComment', ({ model }) =>
    model.state === 'ready' ? moveTo(model, 'comment', model.selected) : model,
  ),
  ChangedComment: ReviewDefinition.update('ChangedComment', (context, { comment }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, saving } = saveComments(changeComment(context.model, comment));

    return context.set(model).run(...saving);
  }),
  DroppedComment: ReviewDefinition.update('DroppedComment', (context, { comment }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, saving } = saveComments(dropComment(context.model, comment));

    return context.set(model).run(...saving);
  }),
  PressedUndoDelete: ReviewDefinition.update('PressedUndoDelete', (context) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, saving } = saveComments(undoDelete(context.model));
    // The button is gone then.
    const focus = model.deletedComments.length === 0 ? [FocusDiff.make({})] : [];

    return context.set(model).run(...saving, ...focus);
  }),
  ClosedDeleted: ReviewDefinition.update('ClosedDeleted', (context) =>
    context.model.state === 'ready'
      ? context.set({ ...context.model, deletedComments: [] }).run(FocusDiff.make({}))
      : context.model,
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
    const { model, saving } = hasNewer
      ? saveComments(failed)
      : { model: refuseLoad(failed), saving: [] };

    return context.set(model).run(...saving);
  }),
  ClosedCommentsProblem: ReviewDefinition.update('ClosedCommentsProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, commentsProblem: undefined } : model,
  ),
};
