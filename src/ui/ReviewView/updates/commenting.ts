import { HtmlCommand } from 'effect/ui/html';

import type { ShownComment } from '../../../core/review.ts';
import { changeComment, dropComments, failSave, finishSave } from '../../comments.ts';
import { EnterBeside, FocusDiff, LeaveComments, WaitForDeleted } from '../browser.ts';
import { ReviewDefinition, ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { moveTo, goInto, stayPlaced } from '../moving.ts';
import { saveComments, searchesAfter } from '../sending.ts';
import { afterSave, refuseLoad, startOver } from '../versions/loading.ts';
import { readingLine, recordStep } from './undoing/steps.ts';

type Shown = typeof ShownComment.Type;

// An older diff or a review editor can still show the text from before a load.
const fromEditor = (model: Ready, id: string, before: string | undefined): Ready => {
  if (before === undefined || model.comments.find((one) => one.id === id)?.text === before) {
    return model;
  }

  const confirmedComments = model.confirmedComments.map((one) =>
    one.id === id ? { ...one, text: before } : one,
  );

  return { ...model, confirmedComments };
};

const countDeleted = ({ deletedComments }: Ready) =>
  deletedComments.flatMap(({ comments }) => comments).length;

const drop = (before: Ready, comments: readonly Shown[]) => {
  const { model, saving } = saveComments(dropComments(before, comments));
  const count = countDeleted(model) - countDeleted(before);
  const notice = count > 0 ? [WaitForDeleted.make({})] : [];

  const deleted = model.deletedComments.at(-1)?.comments.map((comment) => comment.id) ?? [];

  const recorded =
    count === 0
      ? model
      : recordStep(model, {
          at: before.selected,
          line: readingLine(before),
          deleted,
          files: [],
          before: [],
          after: [],
        });

  return {
    model: { ...recorded, justDeleted: before.justDeleted + count },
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
  ChangedComment: ReviewDefinition.update('ChangedComment', (context, { comment, before }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    // A file can finish attaching after the reader deleted its comment from the list.
    const deleted = context.model.deletedComments;

    if (
      comment.kind === 'review' &&
      !context.model.comments.some((one) => one.id === comment.id) &&
      deleted.some(({ comments }) => comments.some(({ id }) => id === comment.id))
    ) {
      return context.model;
    }

    const { model, saving } = saveComments(
      changeComment(fromEditor(context.model, comment.id, before), comment),
    );

    return context.set(model).run(...saving);
  }),
  DroppedComment: ReviewDefinition.update('DroppedComment', (context, { comment, before }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, run } = drop(fromEditor(context.model, comment.id, before), [comment]);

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
  ClosedDeleted: ReviewDefinition.update('ClosedDeleted', (context) =>
    context.model.state === 'ready'
      ? context.set({ ...context.model, justDeleted: 0 }).run(FocusDiff.make({}))
      : context.model,
  ),
  PassedDeleted: ReviewDefinition.update('PassedDeleted', ({ model }) =>
    model.state === 'ready' ? { ...model, justDeleted: 0 } : model,
  ),
  SavedComments: ReviewDefinition.update('SavedComments', (context, { saved }) => {
    if (context.model.state !== 'ready') {
      return context.model;
    }

    const { model, saving } = saveComments(finishSave(context.model, saved));

    const removed = countDeleted(context.model) - countDeleted(model);
    const justDeleted = Math.max(0, model.justDeleted - removed);
    const ids = saved.filter((one) => one.refused).map((one) => one.id);
    const refused = new Set(ids);

    const past =
      removed === 0
        ? model.past
        : model.past.flatMap((step) => {
            if (step.deleted.length === 0) {
              return [step];
            }

            const deleted = step.deleted.filter((id) => !refused.has(id));

            return deleted.length > 0 ? [{ ...step, deleted }] : [];
          });

    const next = afterSave({ ...model, past, justDeleted });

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
  ClosedCommentNotice: ReviewDefinition.update('ClosedCommentNotice', ({ model }) =>
    model.state === 'ready' ? { ...model, commentNotice: undefined } : model,
  ),
  ClosedCommentsProblem: ReviewDefinition.update('ClosedCommentsProblem', ({ model }) =>
    model.state === 'ready' ? { ...model, commentsProblem: undefined } : model,
  ),
};
