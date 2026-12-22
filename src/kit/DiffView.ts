import { Context, Effect, Queue, Schema, Stream } from 'effect';
import { Mount, UiSchema } from 'effect/ui';
import { Html } from 'effect/ui/html';

import type { Arrangement } from './reviewLayout.ts';
import { viewport } from './viewport.ts';

interface Request {
  signal?: AbortSignal | undefined;
  base: boolean;
  index: number;
  resolve: (text: string) => void;
  reject: (error: unknown) => void;
}

export class Pages extends Context.Service<
  Pages,
  { read: (index: number, base: boolean) => Effect.Effect<string, unknown> }
>()('lagotto/kit/Pages') {}

const props = {
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      closed: Schema.optionalKey(Schema.Boolean),
      first: Schema.Int,
      pages: Schema.Array(Schema.Int),
      markdown: Schema.optionalKey(Schema.Boolean),
      breaks: Schema.optionalKey(Schema.Array(Schema.Int)),
      label: Schema.String,
      kind: Schema.String,
    }),
  ),
  order: Schema.NullOr(Schema.Array(Schema.Int)),
  shown: Schema.NullOr(Schema.Array(Schema.Int)),
  jump: Schema.Int,
  sequence: Schema.Int,
};

const Messages = UiSchema.TaggedEnum({ Scrolled: { index: Schema.Int } });

const serve = Effect.fn('serve')(function* (request: Request) {
  const source = yield* Pages;
  const { signal } = request;

  if (signal?.aborted === true) {
    return yield* Effect.void;
  }

  const load = source
    .read(request.index, request.base)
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

export const RenderDiff = Mount.makeStream(
  'RenderDiff',
  { args: props },
  (node: HTMLElement, { files, order, shown, sequence }, changes) =>
    Stream.callback<number, never, Pages>(
      Effect.fnUntraced(function* (queue) {
        const requests = yield* Queue.unbounded<Request>();

        const reader = (base: boolean) => (index: number, signal?: AbortSignal) =>
          pageRequest(signal, (resolve, reject) => {
            Queue.offerUnsafe(requests, { index, resolve, reject, signal, base });
          });

        const active = (index: number) => {
          Queue.offerUnsafe(queue, index);
        };

        let previous = files;
        let jumped = sequence;
        let arrangement: Arrangement = { order, shown };

        const open = () =>
          viewport(node, previous, reader(false), active, reader(true), arrangement);

        let view = open();

        const dispose = () => {
          view.close();
        };

        yield* Effect.addFinalizer(() => Effect.sync(dispose));

        // A jump opens a closed file, so only jump when the reviewer picks one.
        const follow = (next: {
          jump: number;
          sequence: number;
          files: typeof files;
          order: typeof order;
          shown: typeof shown;
        }) =>
          Effect.sync(() => {
            if (previous !== next.files) {
              view.close();
              previous = next.files;
              arrangement = { order: next.order, shown: next.shown };
              view = open();
              jumped = next.sequence;
            }

            if (arrangement.order !== next.order || arrangement.shown !== next.shown) {
              arrangement = { order: next.order, shown: next.shown };
              view.arrange(arrangement);
            }

            if (next.sequence !== jumped) {
              view.jump(next.jump);
            }

            jumped = next.sequence;
          });

        yield* Stream.runForEach(changes, follow).pipe(Effect.forkScoped);

        yield* Stream.fromQueue(requests).pipe(
          Stream.mapEffect(serve, { concurrency: 4 }),
          Stream.runDrain,
          Effect.forkScoped,
        );
      }),
    ),
);

export const DiffView = Html.component({
  name: 'DiffView',
  props: Schema.Struct(props),
  model: Schema.Null,
  message: Messages,
  events: Messages,
}).make({
  init: () => null,
  update: { Scrolled: (context, message) => context.emit(message) },
  view: (h) =>
    h.div
      .class('reviewPane')
      .onMount(RenderDiff(h.props).pipe(Mount.map((index) => Messages.Scrolled({ index })))),
});
