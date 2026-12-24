import type { Html } from 'effect/ui/html';

import type { Comment, ShownComment } from '../core/review.ts';
import { button } from '../kit/controls/button.ts';
import { plural } from '../kit/plural.ts';

type Shown = typeof ShownComment.Type;

type Unsaved = readonly (typeof Comment.Type)[];

export interface Commented {
  readonly comments: readonly Shown[];
  /** Comments whose last text is not saved yet. */
  readonly unsavedComments: Unsaved;
  /** Whether comments are being saved. One save at a time, so that an older text never wins. */
  readonly savingComments: boolean;
  readonly commentsProblem: string | undefined;
  /** What Undo brings back, the last one deleted at the end. */
  readonly deletedComments: readonly Shown[];
}

const withComment = <C extends { readonly id: string }>(all: readonly C[], comment: C) =>
  all.some(({ id }) => id === comment.id)
    ? all.map((other) => (other.id === comment.id ? comment : other))
    : [...all, comment];

const without = <C extends { readonly id: string }>(all: readonly C[], { id }: { id: string }) =>
  all.filter((other) => other.id !== id);

const toSave = ({ id, index, text, lines, under, characters }: Shown): typeof Comment.Type => ({
  id,
  index,
  text,
  lines,
  under,
  ...(characters ? { characters } : {}),
});

/** Takes the comments to save now, unless a save is still under way. */
export const startSave = <M extends Commented>(
  model: M,
): { readonly model: M; readonly saves: readonly Unsaved[] } =>
  model.savingComments || model.unsavedComments.length === 0
    ? { model, saves: [] }
    : {
        model: { ...model, savingComments: true, unsavedComments: [] },
        saves: [model.unsavedComments],
      };

export const changeComment = <M extends Commented>(model: M, comment: Shown): M => ({
  ...model,
  comments: withComment(model.comments, comment),
  unsavedComments: withComment(model.unsavedComments, toSave(comment)),
});

/** Takes a comment away. One that never had any text cannot come back. */
export const dropComment = <M extends Commented>(model: M, comment: Shown): M => ({
  ...model,
  comments: without(model.comments, comment),
  unsavedComments: withComment(model.unsavedComments, { ...toSave(comment), text: '' }),
  deletedComments:
    comment.text.trim() === '' ? model.deletedComments : [...model.deletedComments, comment],
});

export const undoDelete = <M extends Commented>(model: M): M => {
  const comment = model.deletedComments.at(-1);

  return comment
    ? { ...changeComment(model, comment), deletedComments: model.deletedComments.slice(0, -1) }
    : model;
};

export const finishSave = <M extends Commented>(model: M): M => ({
  ...model,
  savingComments: false,
  commentsProblem: undefined,
});

/** Keeps what could not be saved for the next save, except where the reader typed on. */
export const failSave = <M extends Commented>(model: M, failed: Unsaved, message: string): M => {
  const newer = new Set(model.unsavedComments.map(({ id }) => id));

  return {
    ...model,
    savingComments: false,
    commentsProblem: message,
    unsavedComments: [...failed.filter(({ id }) => !newer.has(id)), ...model.unsavedComments],
  };
};

/** Offers to bring back what was deleted, until the reader closes it. */
export const drawDeleted = <M>(
  h: Html.H<M>,
  { deletedComments }: Pick<Commented, 'deletedComments'>,
  messages: { readonly undo: M; readonly close: M },
): Html.Element<M, never, Html.Events, HTMLDivElement, 'div'> | null => {
  const count = deletedComments.length;
  const deleted = count === 1 ? 'Comment' : plural(count, 'comment');

  return count === 0
    ? null
    : h.div
        .class('alert', 'calm')
        .children(
          h.p.attr('role', 'status').children(deleted + ' deleted.'),
          button(h, 'small', messages.undo).children('Undo'),
          button(h, 'small', messages.close).children('Close'),
        );
};
