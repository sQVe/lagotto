import { Context, Effect, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import { viewport } from './viewport.ts';

export type Content = 'page' | 'base' | 'before' | 'after';

interface Request {
  signal?: AbortSignal | undefined;
  content: Content;
  index: number;
  resolve: (text: string) => void;
  reject: (error: unknown) => void;
}

export class Pages extends Context.Service<
  Pages,
  {
    read: (index: number, content: Content) => Effect.Effect<string, unknown>;
    readPages?: (indices: readonly number[]) => Effect.Effect<readonly string[], unknown>;
  }
>()('lagotto/kit/Pages') {}

const props = {
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      closed: Schema.optionalKey(Schema.Boolean),
      first: Schema.Int,
      pages: Schema.Array(Schema.Int),
      markdown: Schema.optionalKey(Schema.Boolean),
      image: Schema.optionalKey(Schema.Boolean),
      picture: Schema.optionalKey(Schema.Boolean),
      breaks: Schema.optionalKey(Schema.Array(Schema.Int)),
      label: Schema.String,
      kind: Schema.String,
      additions: Schema.Int,
      deletions: Schema.Int,
    }),
  ),
  /** Which files to draw, and in what order. */
  listed: Schema.Array(Schema.Int),
  /** What to do with which file, once each time `sequence` changes. */
  act: Schema.Literals(['jump', 'visit', 'toggle', 'copy']),
  target: Schema.Int,
  sequence: Schema.Int,
};

const Props = Schema.Struct(props);

const Messages = UiSchema.TaggedEnum({
  Scrolled: { index: Schema.Int },
  ChangedClosed: { closed: Schema.Array(Schema.Int) },
});

const serve = Effect.fn('serve')(function* (request: Request) {
  const source = yield* Pages;
  const { signal } = request;

  if (signal?.aborted === true) {
    return yield* Effect.void;
  }

  const load = source
    .read(request.index, request.content)
    .pipe(Effect.match({ onFailure: request.reject, onSuccess: request.resolve }));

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

const serveBatch = Effect.fn('serveBatch')(function* (batch: readonly Request[]) {
  const active = batch.filter((request) => request.signal?.aborted !== true);

  if (active.length === 0) {
    return yield* Effect.void;
  }

  const source = yield* Pages;

  if (active.length === 1 || !source.readPages) {
    return yield* Effect.forEach(active, serve, { concurrency: 12 });
  }

  const indices = active.map((request) => request.index);

  return yield* source.readPages(indices).pipe(
    Effect.match({
      onFailure: (error) => {
        for (const request of active) {
          if (request.signal?.aborted !== true) {
            request.reject(error);
          }
        }
      },
      onSuccess: (pages) => {
        for (const [position, request] of active.entries()) {
          if (request.signal?.aborted !== true) {
            request.resolve(pages[position] ?? '');
          }
        }
      },
    }),
  );
});

const batchSize = 16;

export const pageRequest = (
  signal: AbortSignal | undefined,
  enqueue: (resolve: Request['resolve'], reject: Request['reject']) => void,
): Promise<string> => {
  const { promise, resolve, reject } = Promise.withResolvers<string>();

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

type Followed = Pick<typeof Props.Type, 'act' | 'target' | 'sequence' | 'listed'>;

export const RenderDiff = Mount.makeStream(
  'RenderDiff',
  { args: props },
  (node: HTMLElement, { files, listed, sequence }, changes) =>
    Stream.callback<typeof Messages.Type, never, Pages>(
      Effect.fnUntraced(function* (queue) {
        const requests = yield* Queue.unbounded<Request>();
        const batches = yield* Queue.unbounded<readonly Request[]>();
        let pendingPages: Request[] = [];
        let flushScheduled = false;

        const flushPages = () => {
          flushScheduled = false;
          const queued = pendingPages;

          pendingPages = [];

          for (let start = 0; start < queued.length; start += batchSize) {
            Queue.offerUnsafe(batches, queued.slice(start, start + batchSize));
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
              Queue.offerUnsafe(requests, request);
            }
          });

        const report = {
          active: (index: number) => {
            Queue.offerUnsafe(queue, Messages.Scrolled({ index }));
          },
          closed: (closed: readonly number[]) => {
            Queue.offerUnsafe(queue, Messages.ChangedClosed({ closed }));
          },
        };

        let performed = sequence;
        let arranged = listed;

        const view = viewport(
          node,
          files,
          {
            page: reader('page'),
            base: reader('base'),
            before: reader('before'),
            after: reader('after'),
          },
          report,
          listed,
        );

        const dispose = () => {
          view.close();
        };

        yield* Effect.addFinalizer(() => Effect.sync(dispose));

        // A jump opens a closed file, so only jump when the reviewer picks one.
        const perform = {
          jump: view.jump,
          visit: view.visit,
          toggle: view.toggle,
          copy: view.copy,
        };

        const follow = (next: Followed) =>
          Effect.sync(() => {
            if (next.listed !== arranged) {
              arranged = next.listed;
              view.arrange(arranged);
            }

            if (next.sequence !== performed) {
              perform[next.act](next.target);
            }

            performed = next.sequence;
          });

        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);

        yield* Stream.fromQueue(requests).pipe(
          Stream.mapEffect(serve, { concurrency: 8 }),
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
    ChangedClosed: (context, message) => context.emit(message),
  },
  view: (h) => h.div.class('reviewPane').onMount(RenderDiff(h.props)),
});
