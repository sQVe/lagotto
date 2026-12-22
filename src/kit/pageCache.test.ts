import { expect, test } from 'vitest';

import { pageCache } from './pageCache.ts';

test('caches loaded pages and returns them synchronously from peek', async () => {
  let calls = 0;

  const cache = pageCache(async (page) => {
    calls++;

    return 'page-' + page;
  });

  expect(cache.peek(3)).toBeUndefined();
  expect(await cache.load(3)).toBe('page-3');
  expect(cache.peek(3)).toBe('page-3');
  expect(await cache.load(3)).toBe('page-3');
  expect(calls).toBe(1);
});

test('deduplicates concurrent loads and aborts only when the last waiter cancels', async () => {
  let calls = 0;
  let aborted = false;
  const deferred = Promise.withResolvers<string>();

  const cache = pageCache((_page, signal) => {
    calls++;

    signal?.addEventListener('abort', () => {
      aborted = true;
      deferred.reject(new Error('Aborted'));
    });

    return deferred.promise;
  });

  const first = new AbortController();
  const second = new AbortController();
  const firstRead = cache.load(7, first.signal);
  const secondRead = cache.load(7, second.signal);

  expect(calls).toBe(1);

  first.abort();
  await expect(firstRead).rejects.toThrow('Page evicted');
  expect(aborted).toBe(false);

  deferred.resolve('shared');
  expect(await secondRead).toBe('shared');
  expect(cache.peek(7)).toBe('shared');

  const third = new AbortController();
  let cancelled = false;

  const abortingCache = pageCache(
    (_page, signal) =>
      new Promise<string>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          cancelled = true;
          reject(new Error('Cancelled'));
        });
      }),
  );

  const pending = abortingCache.load(9, third.signal);

  third.abort();
  await expect(pending).rejects.toThrow('Page evicted');
  expect(cancelled).toBe(true);
});

test('evicts least recently used pages when exceeding entry or byte limits', async () => {
  const cache = pageCache(async (page) => 'x'.repeat(10) + page, {
    maxEntries: 2,
    maxBytes: 25,
  });

  await cache.load(1);
  await cache.load(2);
  expect(cache.peek(1)).toBe('xxxxxxxxxx1');

  await cache.load(3);
  expect(cache.peek(2)).toBeUndefined();
  expect(cache.peek(1)).toBe('xxxxxxxxxx1');
  expect(cache.peek(3)).toBe('xxxxxxxxxx3');
});

test('prefetch swallows failures without poisoning later reads and clear aborts pending work', async () => {
  let attempt = 0;

  const cache = pageCache(async (page) => {
    attempt++;

    if (attempt === 1) {
      throw new Error('Transient');
    }

    return 'ok-' + page;
  });

  const controller = new AbortController();

  expect(await cache.prefetch(4, controller.signal)).toBeUndefined();
  expect(cache.peek(4)).toBeUndefined();
  expect(await cache.load(4)).toBe('ok-4');

  let aborted = false;

  const hanging = pageCache(
    (_page, signal) =>
      new Promise<string>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('Cleared'));
        });
      }),
  );

  const pending = hanging.load(1);

  hanging.clear();
  await expect(pending).rejects.toThrow('Cleared');
  expect(aborted).toBe(true);
});

test('reloading a page immediately after aborting the last waiter starts a fresh load', async () => {
  let attempt = 0;

  const cache = pageCache((page, signal) => {
    attempt++;
    const current = attempt;

    return new Promise<string>((resolve, reject) => {
      signal?.addEventListener('abort', () => {
        reject(new Error('Aborted-' + current));
      });

      if (current === 2) {
        queueMicrotask(() => {
          resolve('fresh-' + page);
        });
      }
    });
  });

  const first = new AbortController();
  const abandoned = cache.load(5, first.signal);

  first.abort();
  const reloaded = cache.load(5);

  await expect(abandoned).rejects.toThrow('Page evicted');
  expect(await reloaded).toBe('fresh-5');
  expect(attempt).toBe(2);
});

test('handles randomized concurrent loads, aborts, clears, and out-of-order settlements', async () => {
  interface InFlight {
    readonly page: number;
    readonly resolve: (text: string) => void;
    readonly reject: (error: Error) => void;
    settled: boolean;
  }

  let seed = 0x1234_5678;

  const nextInt = (max: number) => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;

    return seed % max;
  };

  const inFlight: InFlight[] = [];

  const cache = pageCache(
    (page, signal) => {
      const deferred = Promise.withResolvers<string>();

      const entry: InFlight = {
        page,
        resolve: deferred.resolve,
        reject: deferred.reject,
        settled: false,
      };

      inFlight.push(entry);

      signal?.addEventListener('abort', () => {
        if (!entry.settled) {
          entry.settled = true;
          deferred.reject(new Error('Aborted'));
        }
      });

      return deferred.promise;
    },
    { maxEntries: 3, maxBytes: 64 },
  );

  const waiters: { controller: AbortController; promise: Promise<string>; page: number }[] = [];

  for (let step = 0; step < 80; step++) {
    const action = nextInt(5);

    if (action <= 1) {
      const page = nextInt(4);
      const controller = new AbortController();
      const promise = cache.load(page, controller.signal);

      promise.catch(() => undefined);
      waiters.push({ controller, promise, page });
    } else if (action === 2 && waiters.length > 0) {
      const index = nextInt(waiters.length);
      const waiter = waiters.splice(index, 1)[0];

      waiter?.controller.abort();
    } else if (action === 3 && inFlight.length > 0) {
      const index = nextInt(inFlight.length);
      const entry = inFlight.splice(index, 1)[0];

      if (entry && !entry.settled) {
        entry.settled = true;
        entry.resolve('page-' + entry.page);
      }
    } else if (action === 4) {
      cache.clear();
    }
  }

  for (const entry of inFlight) {
    if (!entry.settled) {
      entry.settled = true;
      entry.resolve('page-' + entry.page);
    }
  }

  for (const waiter of waiters) {
    const outcome = await waiter.promise.then(
      (value) => value,
      () => 'aborted',
    );

    expect(outcome === 'aborted' || outcome === 'page-' + waiter.page).toBe(true);
  }

  const finalLoad = cache.load(2);

  for (const entry of inFlight) {
    if (!entry.settled) {
      entry.settled = true;
      entry.resolve('page-' + entry.page);
    }
  }

  expect(await finalLoad).toBe('page-2');
});
