import { Context, Effect } from 'effect';

import type { HiddenLines, OldFile, PageResult } from '../../core/review.ts';
import { pageRequest } from './pageRequest.ts';
import type { Readers } from './reviewPane.ts';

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
  readOldFile?: (index: number, withScopes: boolean) => Effect.Effect<OldFile, unknown>;
  readHidden?: (lines: HiddenLines) => Effect.Effect<string, unknown>;
  attachFile?: (
    name: string,
    bytes: Uint8Array<ArrayBuffer>,
  ) => Effect.Effect<{ readonly path: string; readonly isPicture: boolean }, unknown>;
  /** The address of an attached picture. */
  readAttachment?: (path: string) => Effect.Effect<string, unknown>;
}

export class Pages extends Context.Service<
  Pages,
  PageSource & {
    /** The pages of one version of the review, which stay the same after a newer one is loaded. */
    at?: (version: number) => PageSource;
  }
>()('lagotto/ui/DiffView/Pages') {}

const batchSize = 16;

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

/** What reads the pages of one version of the review. */
export const readersFor = (
  source: PageSource,
  run: (request: Effect.Effect<void, never, Pages>) => void,
  runBatch: (batch: Effect.Effect<unknown, never, Pages>) => void,
  closing: AbortSignal,
): Readers => {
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
  const noFiles = Effect.fail('The host keeps no files.');

  return {
    page: reader('page'),
    base: reader('base'),
    before: reader('before'),
    after: reader('after'),
    old: (index: number, signal: AbortSignal, withScopes = false) =>
      ask(signal, source.readOldFile?.(index, withScopes) ?? unknown),
    hidden: (lines: HiddenLines, signal?: AbortSignal) =>
      ask(signal, source.readHidden?.(lines) ?? unknown),
    attachments: {
      attach: (name: string, bytes: Uint8Array<ArrayBuffer>) =>
        ask(closing, source.attachFile?.(name, bytes) ?? noFiles),
      readPicture: (path: string) => ask(undefined, source.readAttachment?.(path) ?? noFiles),
    },
  };
};
