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
