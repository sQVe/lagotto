import type { Read } from './selection.ts';

interface Pending {
  readonly controller: AbortController;
  readonly promise: Promise<string>;
  waiters: number;
}

export interface PageCache {
  readonly peek: (page: number) => string | undefined;
  readonly load: Read;
  readonly prefetch: (page: number, signal: AbortSignal) => Promise<string | undefined>;
  readonly clear: () => void;
}

const defaultMaxEntries = 400;
const defaultMaxBytes = 4_000_000;

export const pageCache = (
  read: Read,
  limits?: { readonly maxEntries?: number; readonly maxBytes?: number },
): PageCache => {
  const maxEntries = limits?.maxEntries ?? defaultMaxEntries;
  const maxBytes = limits?.maxBytes ?? defaultMaxBytes;
  const entries = new Map<number, string>();
  const pending = new Map<number, Pending>();
  let totalBytes = 0;

  const remember = (page: number, text: string) => {
    const existing = entries.get(page);

    if (existing !== undefined) {
      totalBytes -= existing.length;
      entries.delete(page);
    }

    entries.set(page, text);
    totalBytes += text.length;

    const overLimit = () => {
      const overBytes = totalBytes > maxBytes && entries.size > 1;

      return entries.size > maxEntries || overBytes;
    };

    while (overLimit()) {
      const oldest = entries.entries().next().value;

      if (!oldest) {
        break;
      }

      entries.delete(oldest[0]);
      totalBytes -= oldest[1].length;
    }
  };

  const peek = (page: number): string | undefined => {
    const cached = entries.get(page);

    if (cached === undefined) {
      return undefined;
    }

    entries.delete(page);
    entries.set(page, cached);

    return cached;
  };

  const start = (page: number): Pending => {
    const existing = pending.get(page);

    if (existing) {
      return existing;
    }

    const controller = new AbortController();

    const promise = read(page, controller.signal)
      .then((text) => {
        if (!controller.signal.aborted) {
          remember(page, text);
        }

        return text;
      })
      .finally(() => {
        if (pending.get(page)?.controller === controller) {
          pending.delete(page);
        }
      });

    // Avoid unhandled rejection warnings when the last waiter aborts before the read settles.
    promise.catch(() => undefined);

    const entry: Pending = { controller, promise, waiters: 0 };

    pending.set(page, entry);

    return entry;
  };

  const load: Read = (page, signal) => {
    const cached = peek(page);

    if (cached !== undefined) {
      return Promise.resolve(cached);
    }

    if (signal?.aborted === true) {
      return Promise.reject(new Error('Page evicted'));
    }

    const entry = start(page);

    entry.waiters++;

    const { promise, resolve, reject } = Promise.withResolvers<string>();
    let settled = false;

    const detach = () => {
      if (settled) {
        return false;
      }

      settled = true;
      entry.waiters--;

      if (entry.waiters <= 0) {
        if (pending.get(page) === entry) {
          pending.delete(page);
        }

        entry.controller.abort();
      }

      return true;
    };

    const cancel = () => {
      if (detach()) {
        reject(new Error('Page evicted'));
      }
    };

    const release = () => {
      signal?.removeEventListener('abort', cancel);

      return detach();
    };

    signal?.addEventListener('abort', cancel, { once: true });

    entry.promise
      .then((text) => {
        if (release()) {
          resolve(text);
        }
      })
      .catch((error: unknown) => {
        if (release()) {
          reject(error);
        }
      });

    return promise;
  };

  const prefetch = (page: number, signal: AbortSignal): Promise<string | undefined> => {
    const cached = peek(page);

    if (cached !== undefined) {
      return Promise.resolve(cached);
    }

    if (signal.aborted) {
      return Promise.resolve(undefined);
    }

    return load(page, signal).catch(() => undefined);
  };

  const clear = () => {
    for (const entry of pending.values()) {
      entry.controller.abort();
    }

    pending.clear();
    entries.clear();
    totalBytes = 0;
  };

  return { peek, load, prefetch, clear };
};
