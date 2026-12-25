import { Context, Effect, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { CommentKey } from '../../core/choices/choices.ts';
import { LineRanges, Lines } from '../../core/lineRanges.ts';
import { layouts, noFile, ShownComment, Start } from '../../core/review.ts';
import type { HiddenLines, OldFile, PageResult } from '../../core/review.ts';
import { nearestNow, sameFiles, stillListed } from '../reload/sameFiles.ts';
import { moveKept } from './keptReview.ts';
import type { KeptReview } from './keptReview.ts';
import { ignoreTyping } from './strayTyping.ts';
import { viewport } from './viewport.ts';

type Content = 'page' | 'base' | 'before' | 'after';

interface Request {
  signal?: AbortSignal | undefined;
  content: Content;
  index: number;
  resolve: (text: string) => void;
  reject: (error: unknown) => void;
}

export type PageBatchItem = typeof PageResult.Type;

export interface PageSource {
  read: (index: number, content: Content) => Effect.Effect<string, unknown>;
  readPages?: (indices: readonly number[]) => Effect.Effect<readonly PageBatchItem[], unknown>;
  batchLimit?: number;
  readOldFile?: (index: number) => Effect.Effect<OldFile, unknown>;
  readHidden?: (lines: HiddenLines) => Effect.Effect<string, unknown>;
}

export class Pages extends Context.Service<
  Pages,
  PageSource & {
    /** The pages of one version of the review, which stay the same after a newer one is loaded. */
    at?: (version: number) => PageSource;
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
  /** Changes when the changes are loaded again, together with the files. */
  version: Schema.Int,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      from: Schema.optionalKey(Schema.String),
      status: Schema.String,
      old: Schema.optionalKey(Schema.String),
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
  /** Which files are out of date, and whether each still differs from the base. */
  newer: Schema.Array(Schema.Struct({ index: Schema.Int, differs: Schema.Boolean })),
  /** Which files came with the last load, until the reader has been there. */
  updated: Schema.Array(Schema.Int),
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
  /** The reader left the end of the diff, where these files were on screen. */
  PassedEnd: { files: Schema.Array(Schema.Int) },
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

/** Files have other numbers in another version, so what a pane reports counts only for its own. */
export const Reported = UiSchema.TaggedEnum({
  Reported: { version: Schema.Int, message: Messages },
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

type Given = typeof Props.Type;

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

type Send = (message: typeof Messages.Type) => void;

const reportTo = (send: Send) => ({
  active: (index: number) => {
    send(Messages.Scrolled({ index }));
  },
  passedEnd: (files: readonly number[]) => {
    send(Messages.PassedEnd({ files }));
  },
  reached: (index: number, line: number, removed: boolean) => {
    send(Messages.ReachedChange({ index, line, removed }));
  },
  closed: (closed: readonly number[]) => {
    send(Messages.ChangedClosed({ closed }));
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

    send(Messages.ChangedShown({ files: changed }));
  },
  layout: (drawn: 'split' | 'unified') => {
    send(Messages.ChangedLayout({ layout: drawn }));
  },
  copying: (step: 'started' | 'failed') => {
    const message = step === 'started' ? Messages.StartedCopy() : Messages.FailedCopy();

    send(message);
  },
  offering: (available: boolean) => {
    send(Messages.OfferedCopy({ available }));
  },
  view: (index: number) => {
    send(Messages.ToggledViewed({ index }));
  },
  review: (index: number) => {
    send(Messages.ToggledReview({ index }));
  },
  putOff: (index: number) => {
    send(Messages.PutOff({ index }));
  },
  whitespace: (index: number) => {
    send(Messages.ToggledWhitespace({ index }));
  },
  turned: (index: number) => {
    send(Messages.TurnedFile({ index }));
  },
  skipped: (index: number) => {
    send(Messages.SkippedFile({ index }));
  },
  passed: (index: number, direction: 1 | -1) => {
    send(Messages.PassedChanges({ index, direction }));
  },
  escaped: () => {
    send(Messages.PressedEscape());
  },
  located: (index: number, line: number) => {
    send(Messages.LocatedLine({ index, line }));
  },
  lines: (picked: readonly (typeof Picked.Type)[], marked: boolean, go: boolean) => {
    send(Messages.MarkedLines({ picked, viewed: marked, go }));
  },
  commented: (comment: typeof ShownComment.Type) => {
    send(Messages.ChangedComment({ comment }));
  },
  uncommented: (comment: typeof ShownComment.Type) => {
    send(Messages.DroppedComment({ comment }));
  },
});

/** What reads the pages of one version of the review. */
const readersFor = (
  source: PageSource,
  run: (request: Effect.Effect<void, never, Pages>) => void,
  runBatch: (batch: Effect.Effect<unknown, never, Pages>) => void,
) => {
  const limit = source.batchLimit ?? batchSize;
  let pendingPages: Request[] = [];
  let flushScheduled = false;

  const flushPages = () => {
    flushScheduled = false;
    const queued = pendingPages;

    pendingPages = [];

    for (let start = 0; start < queued.length; start += limit) {
      runBatch(serveBatch(queued.slice(start, start + limit)));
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
        run(serve(request));
      }
    });

  const ask = <A>(signal: AbortSignal | undefined, read: Effect.Effect<A, unknown>) =>
    pageRequest<A>(signal, (resolve, reject) => {
      const load = read.pipe(Effect.match({ onFailure: reject, onSuccess: resolve }));

      run(answer(signal, load));
    });

  const unknown = Effect.fail('The host has no hidden lines.');

  return {
    page: reader('page'),
    base: reader('base'),
    before: reader('before'),
    after: reader('after'),
    old: (index: number, signal: AbortSignal) =>
      ask(signal, source.readOldFile?.(index) ?? unknown),
    hidden: (lines: HiddenLines, signal?: AbortSignal) =>
      ask(signal, source.readHidden?.(lines) ?? unknown),
  };
};

const stopEvent = (event: Event) => {
  event.preventDefault();
  event.stopPropagation();
};

/** Draws one version of the review in a pane of its own. */
const drawReview = (
  node: HTMLElement,
  readers: ReturnType<typeof readersFor>,
  given: Given,
  send: Send,
  kept?: KeptReview,
) => {
  const { files, sequence, version } = given;
  const pane = document.createElement('div');

  pane.className = 'reviewPane';
  pane.toggleAttribute('data-waiting', kept !== undefined);
  node.append(pane);

  let performed = sequence;
  let searched: typeof Search.Type | undefined;
  let { listed: arranged, viewed, parts, changed, cleared, waiting, comments } = given;
  let { newer, updated } = given;
  const view = viewport(pane, files, readers, reportTo(send), { ...given, ...(kept && { kept }) });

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

  return {
    version,
    follow: (next: Given) => {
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

      const isSame = next.viewed === viewed && next.parts === parts;
      const isAsRead = next.changed === changed && next.cleared === cleared;

      if (!isSame || !isAsRead || next.waiting !== waiting) {
        ({ viewed, parts, changed, cleared, waiting } = next);
        view.mark(next);
      }

      if (next.comments !== comments) {
        ({ comments } = next);
        view.showComments(comments);
      }

      if (next.newer !== newer || next.updated !== updated) {
        ({ newer, updated } = next);
        view.sayStates(next);
      }

      if (next.sequence !== performed) {
        perform[next.act](next.target);
      }

      performed = next.sequence;
    },
    /** Says what a newer version goes on from. */
    leave: (next: Given): KeptReview => {
      // Its files have other numbers than those in the menu now.
      pane.addEventListener('contextmenu', stopEvent, { capture: true });
      pane.toggleAttribute('data-leaving', true);
      const same = sameFiles(files, next.files);
      // A file that is done now is out of the diff, although the review still has it.
      const shown = { now: stillListed(same, next.listed) };
      const near = (index: number) => nearestNow(shown, arranged, index);

      return moveKept(view.keep(), files, next.files, { now: same.now, near });
    },
    ready: view.ready,
    show: view.show,
    /** What the reader typed that the review did not know of when this version was left. */
    writing: () => view.writing(comments),
    findPage: view.findPage,
    write: view.write,
    /** Whether a comment is there, and its file too. */
    hasComment: (id: string) =>
      comments.some((comment) => comment.id === id && comment.index !== noFile),
    hasFocus: () => pane.contains(document.activeElement),
    focus: () => {
      pane.querySelector<HTMLElement>('.diff')?.focus({ preventScroll: true });
    },
    close: () => {
      view.close();
      pane.remove();
    },
  };
};

export const RenderDiff = Mount.makeStream(
  'RenderDiff',
  { args: props },
  (node: HTMLElement, first, changes) =>
    Stream.callback<typeof Reported.Type, never, Pages>(
      Effect.fnUntraced(function* (queue) {
        const pages = yield* Pages;
        const requests = yield* Queue.unbounded<Effect.Effect<void>>();
        const batches = yield* Queue.unbounded<Effect.Effect<unknown>>();

        const drawVersion = (given: Given, kept?: KeptReview) => {
          const { version } = given;
          const source = pages.at?.(version) ?? pages;

          const send: Send = (message) => {
            Queue.offerUnsafe(queue, Reported.Reported({ version, message }));
          };

          const readers = readersFor(
            source,
            (request) => {
              Queue.offerUnsafe(requests, Effect.provideService(request, Pages, source));
            },
            (batch) => {
              Queue.offerUnsafe(batches, Effect.provideService(batch, Pages, source));
            },
          );

          return drawReview(node, readers, given, send, kept);
        };

        let shown = drawVersion(first);
        /** A newer version that draws out of sight, until its code is there. */
        let waiting: typeof shown | undefined;

        /** The comment that the reader goes back to when a dialog closes. */
        let returning: ReturnType<typeof shown.writing>['cursor'];

        const giveCursor = (
          version: typeof shown,
          page?: Awaited<ReturnType<typeof shown.findPage>>,
        ) => {
          const cursor = returning;

          if (version !== shown) {
            return;
          }

          returning = undefined;

          const { activeElement } = document;
          const isInClosed = activeElement?.closest('dialog:not(:modal)') != null;

          // The browser gives the focus back itself, but not to a version that is gone.
          if (activeElement === document.body || isInClosed) {
            shown.focus();
          }

          if (cursor && shown.hasFocus() && shown.hasComment(cursor.id)) {
            shown.write({ texts: new Map(), cursor }, page);
          }
        };

        const swap = (page?: Awaited<ReturnType<typeof shown.findPage>>) => {
          if (waiting) {
            const hadFocus = shown.hasFocus();
            const { texts, cursor = returning } = shown.writing();
            const dialog = document.querySelector('dialog:modal');
            const next = waiting;

            waiting.show();
            shown.close();
            shown = waiting;
            waiting = undefined;

            if (hadFocus) {
              shown.focus();
            }

            shown.write({ texts });
            returning = cursor;

            if (dialog) {
              const back = () => {
                giveCursor(next, page);
              };

              dialog.addEventListener('close', back, { once: true });
            } else {
              giveCursor(next, page);
            }

            // Its file can be gone, or its page too slow to read.
            if (cursor && document.activeElement?.matches('.commentField') !== true) {
              ignoreTyping();
            }
          }
        };

        const dispose = () => {
          if (shown.writing().cursor) {
            ignoreTyping();
          }

          waiting?.close();
          shown.close();
        };

        yield* Effect.addFinalizer(() => Effect.sync(dispose));

        const swapWhenReady = async (newer: typeof shown) => {
          await newer.ready();

          const { cursor = returning } = shown.writing();

          const page = cursor && (await newer.findPage(cursor.id, cursor.part ?? 0));

          if (waiting === newer) {
            swap(page);
          }
        };

        const follow = (next: Given) =>
          Effect.sync(() => {
            if (next.version !== (waiting ?? shown).version) {
              const kept = (waiting ?? shown).leave(next);

              waiting?.close();
              waiting = drawVersion(next, kept);
              swapWhenReady(waiting).catch(reportError);
            }

            (waiting ?? shown).follow(next);
          });

        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);

        yield* Stream.fromQueue(requests).pipe(
          Stream.mapEffect((request) => request, { concurrency: 8 }),
          Stream.runDrain,
          Effect.forkScoped,
        );

        yield* Stream.fromQueue(batches).pipe(
          Stream.mapEffect((batch) => batch, { concurrency: 4 }),
          Stream.runDrain,
          Effect.forkScoped,
        );
      }),
    ),
);

/** What the reader writes in an older version counts too, although its lines have other numbers. */
const commentNow = (
  { comments }: Pick<typeof Props.Type, 'comments'>,
  message: typeof Messages.Type,
): typeof Messages.Type | undefined => {
  if (!('comment' in message)) {
    return undefined;
  }

  const { id, text } = message.comment;
  const known = comments.find((comment) => comment.id === id);

  return { ...message, comment: { ...(known ?? { ...message.comment, index: noFile }), text } };
};

export const DiffView = Html.component({
  name: 'DiffView',
  props: Props,
  model: Schema.Null,
  message: Reported,
  events: Messages,
}).make({
  init: () => null,
  update: {
    Reported: (context, { version, message }) => {
      const now = version === context.props.version ? message : commentNow(context.props, message);

      return now ? context.emit(now) : context.model;
    },
  },
  view: (h) => h.div.class('reviewPanes').onMount(RenderDiff(h.props)),
});
