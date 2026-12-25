import { Context, Effect, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { CommentKey } from '../../core/choices/choices.ts';
import { LineRanges, Lines } from '../../core/lineRanges.ts';
import { layouts, ShownComment, Start } from '../../core/review.ts';
import type { HiddenLines, OldFile, PageResult } from '../../core/review.ts';
import { viewport } from './viewport.ts';

export type Content = 'page' | 'base' | 'before' | 'after';

interface Request {
  signal?: AbortSignal | undefined;
  content: Content;
  index: number;
  resolve: (text: string) => void;
  reject: (error: unknown) => void;
}

export type PageBatchItem = typeof PageResult.Type;

export class Pages extends Context.Service<
  Pages,
  {
    read: (index: number, content: Content) => Effect.Effect<string, unknown>;
    readPages?: (indices: readonly number[]) => Effect.Effect<readonly PageBatchItem[], unknown>;
    batchLimit?: number;
    readOldFile?: (index: number) => Effect.Effect<OldFile, unknown>;
    readHidden?: (lines: HiddenLines) => Effect.Effect<string, unknown>;
  }
>()('lagotto/ui/DiffView/Pages') {}

const Picked = Schema.Struct({
  index: Schema.Int,
  lines: Lines,
  quiet: Schema.optionalKey(Schema.Boolean),
});

const Search = Schema.Struct({
  query: Schema.String,
  lines: Schema.Array(
    Schema.Struct({
      file: Schema.Int,
      kind: Schema.Literals(['added', 'removed', 'unchanged']),
      line: Schema.Int,
      places: Schema.optionalKey(Schema.Tuple([Start, Start])),
      count: Schema.Int,
    }),
  ),
  row: Schema.Int,
  nth: Schema.Int,
});

const props = {
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      closed: Schema.optionalKey(Schema.Boolean),
      ...layouts,
      /** The diff without whitespace changes, when that hides something. */
      quiet: Schema.optionalKey(
        Schema.Struct({
          ...layouts,
          starts: Schema.Struct({ quiet: Schema.Array(Start), whole: Schema.Array(Start) }),
        }),
      ),
      markdown: Schema.optionalKey(Schema.Boolean),
      image: Schema.optionalKey(Schema.Boolean),
      picture: Schema.optionalKey(Schema.Boolean),
      label: Schema.String,
      note: Schema.optionalKey(Schema.String),
      kind: Schema.String,
    }),
  ),
  /** Which files to draw, and in what order. */
  listed: Schema.Array(Schema.Int),
  /** Whether Markdown and SVG files open rendered. A change applies the next time the diff is mounted. */
  rendered: Schema.Boolean,
  layout: Schema.Literals(['automatic', 'split', 'unified']),
  wrap: Schema.Boolean,
  /** The font of the code, or nothing for the one that comes with Lagotto. */
  font: Schema.String,
  /** The size of the code, in pixels. */
  textSize: Schema.Int,
  tabWidth: Schema.Int,
  commentKey: CommentKey,
  hideWhitespace: Schema.Boolean,
  /** The files that show their whitespace changes all the same. */
  exposed: Schema.Array(Schema.Int),
  /** Which files the reviewer has viewed. A change closes or opens the file. */
  viewed: Schema.Array(Schema.Int),
  /** Which files are viewed in part. */
  parts: Schema.Array(Schema.Struct({ ...Picked.fields, left: Schema.Int })),
  /** Which files changed after they were viewed. */
  changed: Schema.Array(Schema.Int),
  /** Which files were cleared without reading them, and which of them changed since. */
  cleared: Schema.Array(Schema.Struct({ index: Schema.Int, changed: Schema.Boolean })),
  /** Which files wait in Review, in order. */
  waiting: Schema.Array(Schema.Int),
  /** The comments of the review. The text in a box counts from the moment it is there. */
  comments: Schema.Array(ShownComment),
  search: Schema.optionalKey(Search),
  /** What to do with which file, once each time `sequence` changes. */
  act: Schema.Literals([
    'visit',
    'open',
    'pick',
    'file',
    'part',
    'step',
    'first',
    'last',
    'match',
    'toggle',
    'turnWhole',
    'collapseAll',
    'expandAll',
    'copy',
    'comment',
    'locate',
  ]),
  /**
   * A file, or for a step 1 for the next change and -1 for the previous one. To locate the reader in
   * any file, it is -1.
   */
  target: Schema.Int,
  sequence: Schema.Int,
};

const Props = Schema.Struct(props);

/** Whether a file hides code, or shows all of it because the reader opened it. */
export const Shown = Schema.NullOr(Schema.Literals(['part', 'whole']));

const Messages = UiSchema.TaggedEnum({
  Scrolled: { index: Schema.Int },
  ReachedChange: { index: Schema.Int, line: Schema.Int, removed: Schema.Boolean },
  ChangedClosed: { closed: Schema.Array(Schema.Int) },
  /** How much each file shows, and the new numbers of the hidden lines that are open. */
  ChangedShown: {
    files: Schema.Array(Schema.Struct({ index: Schema.Int, shown: Shown, opened: LineRanges })),
  },
  /** Which layout is drawn, at first and after each change. */
  ChangedLayout: { layout: Schema.Literals(['split', 'unified']) },
  StartedCopy: {},
  FailedCopy: {},
  /** Whether there is something to copy. */
  OfferedCopy: { available: Schema.Boolean },
  ToggledViewed: { index: Schema.Int },
  ToggledReview: { index: Schema.Int },
  PutOff: { index: Schema.Int },
  ToggledWhitespace: { index: Schema.Int },
  /** A press can turn the mark of the whole current file. */
  TurnedFile: { index: Schema.Int },
  /** Space goes on from a file that is viewed already. */
  SkippedFile: { index: Schema.Int },
  /** The reader asked for the change after the last one listed (1), or before the first (-1). */
  PassedChanges: { index: Schema.Int, direction: Schema.Literals([1, -1]) },
  PressedEscape: {},
  /** Where the reader was when asked: a line of the new version of a file. */
  LocatedLine: { index: Schema.Int, line: Schema.Int },
  /** Lines were marked, or their marks taken away. `go` says whether to go to the next file. */
  MarkedLines: { picked: Schema.Array(Picked), viewed: Schema.Boolean, go: Schema.Boolean },
  /** The text of a comment changed. */
  ChangedComment: { comment: ShownComment },
  /** A comment was deleted or emptied. It has the text to bring back. */
  DroppedComment: { comment: ShownComment },
});

const answer = Effect.fn('answer')(function* (
  signal: AbortSignal | undefined,
  load: Effect.Effect<void>,
) {
  if (signal?.aborted === true) {
    return yield* Effect.void;
  }

  if (!signal) {
    return yield* load;
  }

  const cancelled = Effect.callback<undefined>((resume) => {
    const stop = () => {
      resume(Effect.undefined);
    };

    if (signal.aborted) {
      stop();

      return Effect.void;
    }

    signal.addEventListener('abort', stop);

    return Effect.sync(() => {
      signal.removeEventListener('abort', stop);
    });
  });

  return yield* Effect.raceFirst(cancelled, load);
});

const serve = Effect.fn('serve')(function* ({ signal, index, content, resolve, reject }: Request) {
  const source = yield* Pages;

  const load = source
    .read(index, content)
    .pipe(Effect.match({ onFailure: reject, onSuccess: resolve }));

  return yield* answer(signal, load);
});

const allAborted = (requests: readonly Request[]) => {
  const signals = requests.map((request) => request.signal);

  if (signals.some((signal) => signal === undefined)) {
    return undefined;
  }

  return Effect.callback<undefined>((resume) => {
    const check = () => {
      if (signals.every((signal) => signal?.aborted === true)) {
        resume(Effect.undefined);
      }
    };

    if (signals.every((signal) => signal?.aborted === true)) {
      resume(Effect.undefined);

      return Effect.void;
    }

    for (const signal of signals) {
      signal?.addEventListener('abort', check);
    }

    return Effect.sync(() => {
      for (const signal of signals) {
        signal?.removeEventListener('abort', check);
      }
    });
  });
};

const settleBatch = (active: readonly Request[], items: readonly PageBatchItem[]) => {
  for (const [position, request] of active.entries()) {
    if (request.signal?.aborted === true) {
      continue;
    }

    const item = items[position];

    if (item?.ok === true) {
      request.resolve(item.text);
    } else {
      request.reject(new Error(item?.message ?? 'Unknown review page.'));
    }
  }
};

export const serveBatch = Effect.fn('serveBatch')(function* (batch: readonly Request[]) {
  const active = batch.filter((request) => request.signal?.aborted !== true);

  if (active.length === 0) {
    return yield* Effect.void;
  }

  const source = yield* Pages;

  if (active.length === 1 || !source.readPages) {
    return yield* Effect.forEach(active, serve, { concurrency: 12 });
  }

  const indices = active.map((request) => request.index);

  const load = source.readPages(indices).pipe(
    Effect.match({
      onFailure: (error) => {
        for (const request of active) {
          if (request.signal?.aborted !== true) {
            request.reject(error);
          }
        }
      },
      onSuccess: (items) => {
        settleBatch(active, items);
      },
    }),
  );

  const cancelled = allAborted(active);

  if (!cancelled) {
    return yield* load;
  }

  return yield* Effect.raceFirst(cancelled, load);
});

const batchSize = 16;

export const pageRequest = <A = string>(
  signal: AbortSignal | undefined,
  enqueue: (resolve: (answered: A) => void, reject: Request['reject']) => void,
): Promise<A> => {
  const { promise, resolve, reject } = Promise.withResolvers<A>();

  const cancel = () => {
    reject(new Error('Page evicted'));
  };

  if (signal?.aborted === true) {
    cancel();
  } else {
    signal?.addEventListener('abort', cancel);
    enqueue(resolve, reject);
  }

  return promise.finally(() => signal?.removeEventListener('abort', cancel));
};

type Followed = Omit<typeof Props.Type, 'files' | 'rendered'>;

const isSameSearch = (a?: typeof Search.Type, b?: typeof Search.Type) => {
  const isSameMatch = a?.row === b?.row && a?.nth === b?.nth;

  return isSameMatch && a?.query === b?.query && a?.lines === b?.lines;
};

const isSameList = (a: readonly number[], b: readonly number[]) => {
  if (a === b) {
    return true;
  }

  return a.length === b.length && a.every((index, place) => index === b[place]);
};

export const RenderDiff = Mount.makeStream(
  'RenderDiff',
  { args: props },
  (node: HTMLElement, { files, rendered, sequence, ...first }, changes) =>
    Stream.callback<typeof Messages.Type, never, Pages>(
      Effect.fnUntraced(function* (queue) {
        const source = yield* Pages;
        const limit = source.batchLimit ?? batchSize;
        const requests = yield* Queue.unbounded<Effect.Effect<void, never, Pages>>();
        const batches = yield* Queue.unbounded<readonly Request[]>();
        let pendingPages: Request[] = [];
        let flushScheduled = false;

        const flushPages = () => {
          flushScheduled = false;
          const queued = pendingPages;

          pendingPages = [];

          for (let start = 0; start < queued.length; start += limit) {
            Queue.offerUnsafe(batches, queued.slice(start, start + limit));
          }
        };

        const reader = (content: Content) => (index: number, signal?: AbortSignal) =>
          pageRequest(signal, (resolve, reject) => {
            const request: Request = { index, resolve, reject, signal, content };

            if (content === 'page') {
              pendingPages.push(request);

              if (!flushScheduled) {
                flushScheduled = true;
                queueMicrotask(flushPages);
              }
            } else {
              Queue.offerUnsafe(requests, serve(request));
            }
          });

        const ask = <A>(signal: AbortSignal | undefined, read: Effect.Effect<A, unknown>) =>
          pageRequest<A>(signal, (resolve, reject) => {
            const load = read.pipe(Effect.match({ onFailure: reject, onSuccess: resolve }));

            Queue.offerUnsafe(requests, answer(signal, load));
          });

        const unknown = Effect.fail('The host has no hidden lines.');

        const report = {
          active: (index: number) => {
            Queue.offerUnsafe(queue, Messages.Scrolled({ index }));
          },
          reached: (index: number, line: number, removed: boolean) => {
            Queue.offerUnsafe(queue, Messages.ReachedChange({ index, line, removed }));
          },
          closed: (closed: readonly number[]) => {
            Queue.offerUnsafe(queue, Messages.ChangedClosed({ closed }));
          },
          shown: (
            now: ReadonlyMap<
              number,
              { readonly shown?: 'part' | 'whole'; readonly opened: typeof LineRanges.Type }
            >,
          ) => {
            const changed = Array.from(now, ([index, { shown = null, opened }]) => ({
              index,
              shown,
              opened,
            }));

            Queue.offerUnsafe(queue, Messages.ChangedShown({ files: changed }));
          },
          layout: (drawn: 'split' | 'unified') => {
            Queue.offerUnsafe(queue, Messages.ChangedLayout({ layout: drawn }));
          },
          copying: (step: 'started' | 'failed') => {
            const message = step === 'started' ? Messages.StartedCopy() : Messages.FailedCopy();

            Queue.offerUnsafe(queue, message);
          },
          offering: (available: boolean) => {
            Queue.offerUnsafe(queue, Messages.OfferedCopy({ available }));
          },
          view: (index: number) => {
            Queue.offerUnsafe(queue, Messages.ToggledViewed({ index }));
          },
          review: (index: number) => {
            Queue.offerUnsafe(queue, Messages.ToggledReview({ index }));
          },
          putOff: (index: number) => {
            Queue.offerUnsafe(queue, Messages.PutOff({ index }));
          },
          whitespace: (index: number) => {
            Queue.offerUnsafe(queue, Messages.ToggledWhitespace({ index }));
          },
          turned: (index: number) => {
            Queue.offerUnsafe(queue, Messages.TurnedFile({ index }));
          },
          skipped: (index: number) => {
            Queue.offerUnsafe(queue, Messages.SkippedFile({ index }));
          },
          passed: (index: number, direction: 1 | -1) => {
            Queue.offerUnsafe(queue, Messages.PassedChanges({ index, direction }));
          },
          escaped: () => {
            Queue.offerUnsafe(queue, Messages.PressedEscape());
          },
          located: (index: number, line: number) => {
            Queue.offerUnsafe(queue, Messages.LocatedLine({ index, line }));
          },
          lines: (picked: readonly (typeof Picked.Type)[], marked: boolean, go: boolean) => {
            Queue.offerUnsafe(queue, Messages.MarkedLines({ picked, viewed: marked, go }));
          },
          commented: (comment: typeof ShownComment.Type) => {
            Queue.offerUnsafe(queue, Messages.ChangedComment({ comment }));
          },
          uncommented: (comment: typeof ShownComment.Type) => {
            Queue.offerUnsafe(queue, Messages.DroppedComment({ comment }));
          },
        };

        let performed = sequence;
        let searched: typeof Search.Type | undefined;
        let { listed: arranged, viewed, parts, changed, cleared, waiting, comments } = first;

        const view = viewport(
          node,
          files,
          {
            page: reader('page'),
            base: reader('base'),
            before: reader('before'),
            after: reader('after'),
            old: (index, signal) => ask(signal, source.readOldFile?.(index) ?? unknown),
            hidden: (lines, signal) => ask(signal, source.readHidden?.(lines) ?? unknown),
          },
          report,
          { ...first, rendered },
        );

        const dispose = () => {
          view.close();
        };

        yield* Effect.addFinalizer(() => Effect.sync(dispose));

        const perform = {
          visit: view.visit,
          open: (index: number) => {
            view.open(index);
            view.visit(index);
          },
          pick: view.pick,
          file: view.turnFile,
          part: view.part,
          step: (direction: number) => {
            const next = direction > 0 ? 1 : -1;

            view.step(next);
          },
          first: view.first,
          last: view.last,
          match: view.match,
          toggle: view.toggle,
          turnWhole: view.turnWhole,
          collapseAll: () => {
            view.foldAll(true);
          },
          expandAll: () => {
            view.foldAll(false);
          },
          copy: view.copy,
          comment: view.comment,
          locate: view.locate,
        };

        const follow = (next: Followed) =>
          Effect.sync(() => {
            if (!isSameSearch(next.search, searched)) {
              searched = next.search;
              view.search(searched);
            }

            if (!isSameList(next.listed, arranged)) {
              arranged = next.listed;
              view.arrange(arranged);
            }

            view.choose(next);
            view.saveWith(next.commentKey);
            view.hide(next);

            const isSameQueue = next.waiting === waiting;

            const isSame = next.viewed === viewed && next.parts === parts;
            const isAsRead = next.changed === changed && next.cleared === cleared;

            if (!isSame || !isAsRead || !isSameQueue) {
              ({ viewed, parts, changed, cleared, waiting } = next);
              view.mark(next);
            }

            if (next.comments !== comments) {
              ({ comments } = next);
              view.showComments(comments);
            }

            if (next.sequence !== performed) {
              perform[next.act](next.target);
            }

            performed = next.sequence;
          });

        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);

        yield* Stream.fromQueue(requests).pipe(
          Stream.mapEffect((request) => request, { concurrency: 8 }),
          Stream.runDrain,
          Effect.forkScoped,
        );

        yield* Stream.fromQueue(batches).pipe(
          Stream.mapEffect(serveBatch, { concurrency: 4 }),
          Stream.runDrain,
          Effect.forkScoped,
        );
      }),
    ),
);

export const DiffView = Html.component({
  name: 'DiffView',
  props: Props,
  model: Schema.Null,
  message: Messages,
  events: Messages,
}).make({
  init: () => null,
  update: {
    Scrolled: (context, message) => context.emit(message),
    ReachedChange: (context, message) => context.emit(message),
    ChangedClosed: (context, message) => context.emit(message),
    ChangedShown: (context, message) => context.emit(message),
    ChangedLayout: (context, message) => context.emit(message),
    StartedCopy: (context, message) => context.emit(message),
    FailedCopy: (context, message) => context.emit(message),
    OfferedCopy: (context, message) => context.emit(message),
    ToggledViewed: (context, message) => context.emit(message),
    ToggledReview: (context, message) => context.emit(message),
    PutOff: (context, message) => context.emit(message),
    ToggledWhitespace: (context, message) => context.emit(message),
    TurnedFile: (context, message) => context.emit(message),
    SkippedFile: (context, message) => context.emit(message),
    PassedChanges: (context, message) => context.emit(message),
    PressedEscape: (context, message) => context.emit(message),
    LocatedLine: (context, message) => context.emit(message),
    MarkedLines: (context, message) => context.emit(message),
    ChangedComment: (context, message) => context.emit(message),
    DroppedComment: (context, message) => context.emit(message),
  },
  view: (h) => h.div.class('reviewPane').onMount(RenderDiff(h.props)),
});
