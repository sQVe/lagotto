import { Effect, Queue, Schema, Stream } from 'effect';
import { Mount } from 'effect/ui';

import { CommentKey } from '../../core/choices/choices.ts';
import type { Attachments } from '../DiffView/comments/box.ts';
import { commentBox } from '../DiffView/comments/box.ts';
import { Pages, readersFor } from '../DiffView/pageReaders.ts';
import { ReviewMessage } from './definition.ts';
import type { Message } from './definition.ts';

interface Context {
  readonly send: (message: Message) => void;
  readonly saveKey: () => typeof CommentKey.Type;
  readonly attachments: () => Attachments;
  readonly afterPress: (action: () => void) => void;
}

const draft = (id: string, initial: string, send: Context['send']) => {
  let comment = { kind: 'review' as const, id, text: initial };
  let fullest = comment.text;
  let ended = false;
  let typed = false;

  const finish = (focus: boolean, remove = false) => {
    if (ended) {
      return;
    }

    ended = true;
    const empty = comment.text.trim() === '';

    if (remove || empty) {
      const text = empty ? fullest : comment.text;

      if (typed || remove) {
        send(ReviewMessage.DroppedComment({ comment: { ...comment, text }, before: comment.text }));
      }
    }

    send(ReviewMessage.EndedReviewComment({ id, focus }));
  };

  return {
    finish,
    ended: () => ended,
    type: (text: string) => {
      if (ended) {
        return;
      }

      const before = comment.text;

      typed = true;
      comment = { ...comment, text };

      if (text.trim() !== '' && text.length >= fullest.length) {
        fullest = text;
      }

      send(ReviewMessage.ChangedComment({ comment, before }));
    },
  };
};

const write = (
  node: HTMLElement,
  id: string,
  initial: string,
  { send, saveKey, attachments, afterPress }: Context,
) => {
  const edit = draft(id, initial, send);

  const finish = (focus: boolean) => {
    if (!box.attaching()) {
      edit.finish(focus);
    }
  };

  const box = commentBox(
    { kind: 'review', id, text: initial },
    {
      type: edit.type,
      remove: () => {
        edit.finish(true, true);
      },
      leave: () => {
        finish(true);
      },
      saveKey,
      focus: () => box.element.toggleAttribute('data-open', true),
      blur: () => {
        box.element.removeAttribute('data-open');

        if (document.hasFocus() && !document.querySelector('dialog:modal')) {
          // A pointer press must end before removing the box shifts the rows below it.
          afterPress(() => {
            if (!box.field.hasFocus()) {
              finish(false);
            }
          });
        }
      },
      attached: () => {
        if (!box.field.hasFocus()) {
          finish(false);
        }
      },
      point: (over) => box.element.toggleAttribute('data-lit', over),
    },
    {
      attach: (name, bytes) => attachments().attach(name, bytes),
      readPicture: (path) => attachments().readPicture(path),
    },
  );

  node.append(box.element);
  box.field.focus();

  return { id, box, finish, ended: edit.ended };
};

const deferUntilRelease = (node: HTMLElement, signal: AbortSignal): Context['afterPress'] => {
  let pressing = false;
  const later = new Set<() => void>();

  const release = () => {
    pressing = false;
    const ready = Array.from(later);

    later.clear();
    ready.forEach((action) => setTimeout(action));
  };

  const listen = { capture: true, signal };

  node.addEventListener(
    'pointerdown',
    () => {
      pressing = true;
    },
    listen,
  );

  globalThis.addEventListener('pointerup', release, listen);
  globalThis.addEventListener('pointercancel', release, listen);

  return (action) => {
    if (pressing) {
      later.add(action);
    } else {
      action();
    }
  };
};

/** Closing the list must not interrupt a file being attached. */
export const reviewEditors = (
  context: Context,
): {
  readonly follow: (holder: HTMLElement | null, id: string | undefined, text: string) => void;
  readonly stop: () => void;
} => {
  let current: string | undefined;
  const opened = new Map<string, ReturnType<typeof write>>();

  const close = (entry: ReturnType<typeof write>) => {
    entry.finish(false);
    entry.box.field.close();
    entry.box.element.remove();

    if (opened.get(entry.id) === entry) {
      opened.delete(entry.id);
    }
  };

  const retire = (entry: ReturnType<typeof write>) => {
    if (entry.id === current) {
      return;
    }

    const pending = entry.box.attaching();

    if (!pending) {
      close(entry);

      return;
    }

    // Undo can open a fresh editor with this id before the old file finishes copying.
    if (entry.ended()) {
      opened.delete(entry.id);

      pending
        .then(() => {
          close(entry);
        })
        .catch(reportError);

      return;
    }

    pending
      .then(() => {
        if (current !== entry.id && opened.get(entry.id) === entry) {
          close(entry);
        }
      })
      .catch(reportError);
  };

  return {
    follow(holder, id, text) {
      current = id;
      opened.forEach(retire);

      if (!holder || id === undefined) {
        return;
      }

      const active = opened.get(id);

      if (active) {
        if (!holder.contains(active.box.element)) {
          holder.append(active.box.element);
          active.box.field.focus();
        }

        return;
      }

      opened.set(id, write(holder, id, text, context));
    },
    stop() {
      opened.forEach(close);
    },
  };
};

export const ReviewEditor = Mount.makeStream(
  'ReviewEditor',
  {
    args: {
      id: Schema.UndefinedOr(Schema.String),
      text: Schema.String,
      version: Schema.Int,
      saveKey: CommentKey,
    },
  },
  (node: HTMLElement, first, changes) =>
    Stream.callback<Message, never, Pages>(
      Effect.fnUntraced(function* (queue) {
        const pages = yield* Pages;
        const signal = yield* Effect.abortSignal;
        const requests = yield* Queue.unbounded<Effect.Effect<unknown>>();
        let current = first;
        const source = () => pages.at?.(current.version) ?? pages;

        const run = (request: Effect.Effect<unknown, never, Pages>) => {
          Queue.offerUnsafe(requests, Effect.provideService(request, Pages, source()));
        };

        const attachments = () => readersFor(source(), run, run, signal).attachments;

        const send = (message: Message) => {
          Queue.offerUnsafe(queue, message);
        };

        yield* Stream.fromQueue(requests).pipe(
          Stream.mapEffect((request) => request, { concurrency: 4 }),
          Stream.runDrain,
          Effect.forkScoped,
        );

        const editors = reviewEditors({
          send,
          saveKey: () => current.saveKey,
          attachments,
          afterPress: deferUntilRelease(node, signal),
        });

        const follow = (next: typeof first) => {
          current = next;
          editors.follow(node.querySelector<HTMLElement>('.reviewEditor'), next.id, next.text);
        };

        const update = (next: typeof first) =>
          Effect.sync(() => {
            follow(next);
          });

        follow(first);
        yield* Effect.addFinalizer(() => Effect.sync(editors.stop));
        yield* Stream.runForEach(changes, update).pipe(Effect.forkScoped);
      }),
    ),
);
