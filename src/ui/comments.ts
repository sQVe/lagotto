import type { Html } from 'effect/ui/html';

import { addInOrder } from '../core/comments/order.ts';
import { noFile } from '../core/review.ts';
import type { Comment, Comments, ConfirmedComment, ShownComment } from '../core/review.ts';
import { button } from '../kit/controls/button.ts';
import { plural } from '../kit/plural.ts';

type Shown = typeof ShownComment.Type;

type Unsaved = readonly (typeof Comment.Type)[];

interface Deleted {
  readonly comments: readonly Shown[];
  /** The ids of all comments before the delete, in the order they were written. */
  readonly order: readonly string[];
}

type Confirmed = readonly (typeof ConfirmedComment.Type)[];

export interface Commented {
  readonly confirmedComments: Confirmed;
  readonly commentNotice: string | undefined;
  readonly comments: readonly Shown[];
  /** Comments whose last text is not saved yet. */
  readonly unsavedComments: Unsaved;
  /** Whether comments are being saved. One save at a time, so that an older text never wins. */
  readonly savingComments: boolean;
  readonly commentsProblem: string | undefined;
  /** What each Undo brings back, the last ones deleted at the end. */
  readonly deletedComments: readonly Deleted[];
}

export const confirmedTexts = (shown: readonly Shown[]): Confirmed =>
  shown.map(({ id, text }) => ({ id, target: id, text }));

const withComment = <C extends { readonly id: string }>(all: readonly C[], comment: C) =>
  all.some(({ id }) => id === comment.id)
    ? all.map((other) => (other.id === comment.id ? comment : other))
    : [...all, comment];

export const toSave = (comment: Shown): typeof Comment.Type => {
  if (comment.kind === 'review') {
    return comment;
  }

  if (comment.kind === 'file') {
    const { kind, id, index, text } = comment;

    return { kind, id, index, text };
  }

  const { kind, id, index, text, lines, under, characters } = comment;

  return { kind, id, index, text, lines, under, ...(characters ? { characters } : {}) };
};

/** Takes the comments to save now, unless a save is still under way. */
export const startSave = <M extends Commented>(
  model: M,
): { readonly model: M; readonly saves: readonly Unsaved[] } =>
  model.savingComments || model.unsavedComments.length === 0
    ? { model, saves: [] }
    : {
        model: { ...model, savingComments: true, unsavedComments: [] },
        saves: [
          model.unsavedComments.map((comment) => {
            const last = model.confirmedComments.find(({ id }) => id === comment.id);
            const target = last && last.target !== comment.id ? { target: last.target } : {};

            return { ...comment, ...target, ...(last?.text == null ? {} : { before: last.text }) };
          }),
        ],
      };

export const changeComment = <M extends Commented>(model: M, comment: Shown): M => ({
  ...model,
  comments: withComment(model.comments, comment),
  unsavedComments: withComment(model.unsavedComments, toSave(comment)),
});

/** Takes comments away, for one Undo to bring back. One that never had any text cannot come back. */
export const dropComments = <M extends Commented>(model: M, dropped: readonly Shown[]): M => {
  const ids = new Set(dropped.map(({ id }) => id));
  const comments = dropped.filter(({ text }) => text.trim() !== '');
  const order = dropped.reduce(withComment, model.comments).map(({ id }) => id);
  const emptied = dropped.map((comment) => ({ ...toSave(comment), text: '' }));

  return {
    ...model,
    comments: model.comments.filter(({ id }) => !ids.has(id)),
    unsavedComments: emptied.reduce(withComment, model.unsavedComments),
    deletedComments:
      comments.length === 0
        ? model.deletedComments
        : [...model.deletedComments, { comments, order }],
  };
};

export const undoDelete = <M extends Commented>(model: M): M => {
  const last = model.deletedComments.at(-1);

  if (!last) {
    return model;
  }

  const known = model.comments.map(({ id }) => id);
  const order = Array.from(new Set([...last.order, ...known]));

  const putBack = (all: readonly Shown[], comment: Shown) =>
    known.includes(comment.id) ? all : addInOrder(all, comment, order);

  const comments = last.comments.reduce(putBack, model.comments);

  const confirmedComments = model.confirmedComments.map((one) =>
    known.includes(one.id) && last.comments.some((comment) => comment.id === one.id)
      ? { ...one, text: null }
      : one,
  );

  const back = { ...model, comments, confirmedComments };
  const restored = last.comments.reduce<M>(changeComment, back);

  return { ...restored, deletedComments: model.deletedComments.slice(0, -1) };
};

export const finishSave = <M extends Commented>(model: M, saved: Confirmed): M => {
  const refused = saved.filter((one) => one.refused).map((one) => one.id);

  const deletedComments = model.deletedComments.flatMap(({ comments, order }) => {
    const left = comments.filter((one) => !refused.includes(one.id));

    return left.length > 0 ? [{ comments: left, order }] : [];
  });

  // Keep the editor's id for its own text. The other text takes the unused id on load.
  let { confirmedComments, commentNotice } = model;

  for (const one of saved) {
    const from = confirmedComments.find((last) => last.id === one.id)?.target ?? one.id;

    if (one.target !== from) {
      const other = { id: one.target, target: from, text: null };

      confirmedComments = withComment(confirmedComments, other);
      commentNotice = 'This comment changed in another window. Both texts are kept.';
    }

    confirmedComments = withComment(confirmedComments, one);
  }

  return {
    ...model,
    deletedComments,
    confirmedComments,
    commentNotice:
      refused.length > 0
        ? 'This comment changed in another window. The newer text was kept.'
        : commentNotice,
    savingComments: false,
    commentsProblem: undefined,
  };
};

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

/**
 * Goes on with the comments of a newer version of the review. Text that is not saved yet stays, for
 * the next save, while its file is there.
 */
export const loadComments = <M extends Commented>(
  model: M,
  { shown: loaded, unsaved: other = [], problem }: typeof Comments.Type,
  now: (index: number) => number | undefined,
): M => {
  const editors = new Map(model.confirmedComments.map(({ id, target }) => [target, id]));
  const local = (comment: Shown) => ({ ...comment, id: editors.get(comment.id) ?? comment.id });
  const shown = loaded.map(local);
  const unsaved = other.map(local);
  const places = new Map([...shown, ...unsaved].map((comment) => [comment.id, comment]));

  const move = (comment: Shown): Shown => {
    const place = places.get(comment.id);

    if (place) {
      return { ...place, text: comment.text };
    }

    return comment.kind === 'review'
      ? comment
      : { ...comment, index: now(comment.index) ?? noFile };
  };

  const texts = new Map(model.unsavedComments.map(({ id, text }) => [id, text]));
  const known = new Set(shown.map(({ id }) => id));

  const added = model.comments
    .filter(({ id }) => texts.has(id) && !known.has(id))
    .map(move)
    .filter((comment) => comment.kind === 'review' || comment.index !== noFile);

  const all = [...shown, ...added].map((comment): Shown => {
    const text = texts.get(comment.id);

    return text === undefined ? comment : Object.assign({}, comment, { text });
  });

  const left = all.filter(({ id }) => texts.has(id));

  return {
    ...model,
    confirmedComments: [
      ...loaded
        .filter((one) => !texts.has(editors.get(one.id) ?? one.id))
        .map(({ id, text }) => ({ id: editors.get(id) ?? id, target: id, text })),
      ...model.confirmedComments.filter(({ id }) => texts.has(id) || !known.has(id)),
    ],
    commentNotice: undefined,
    comments: all.filter((comment) => comment.text !== ''),
    unsavedComments: left.map(toSave),
    commentsProblem: left.length > 0 ? model.commentsProblem : problem,
    deletedComments: model.deletedComments.map(({ comments, order }) => ({
      comments: comments.map(move),
      order,
    })),
  };
};

/** Offers to bring back what was just deleted. */
export const drawDeleted = <M>(
  h: Html.H<M>,
  count: number,
  messages: { readonly undo: M; readonly close: M },
): Html.Element<M, never, Html.Events, HTMLDivElement, 'div'> | null => {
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
