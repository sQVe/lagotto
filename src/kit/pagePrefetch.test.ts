import { afterEach, expect, test } from 'vitest';

import { pageCache } from './pageCache.ts';
import { pagePrefetch } from './pagePrefetch.ts';
import type { PageRenderer } from './pageRenderer.ts';
import type { Block, Documents, FileEntry } from './reviewLayout.ts';

interface IdleRequest {
  readonly id: number;
  readonly callback: IdleRequestCallback;
}

const installScheduler = () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;
  const originalRic = globalThis.requestIdleCallback;
  const originalCancelRic = globalThis.cancelIdleCallback;

  let nextFrame = 1;
  let nextIdle = 1;
  const frames = new Map<number, FrameRequestCallback>();
  const idles = new Map<number, IdleRequest>();

  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
    const id = nextFrame++;

    frames.set(id, callback);

    return id;
  };

  globalThis.cancelAnimationFrame = (id: number) => {
    frames.delete(id);
  };

  globalThis.requestIdleCallback = (callback: IdleRequestCallback) => {
    const id = nextIdle++;

    idles.set(id, { id, callback });

    return id;
  };

  globalThis.cancelIdleCallback = (id: number) => {
    idles.delete(id);
  };

  const flushFrame = async () => {
    const current = Array.from(frames.values());

    frames.clear();

    for (const callback of current) {
      callback(0);
    }

    await new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, 0);
    });
  };

  const flushIdle = (deadline: IdleDeadline) => {
    const current = Array.from(idles.values());

    idles.clear();

    for (const entry of current) {
      entry.callback(deadline);
    }
  };

  const restore = () => {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
    globalThis.requestIdleCallback = originalRic;
    globalThis.cancelIdleCallback = originalCancelRic;
  };

  return { flushFrame, flushIdle, restore, idleCount: () => idles.size };
};

const makeFile = (index: number, overrides: Partial<FileEntry> = {}): FileEntry => ({
  path: 'file-' + index + '.ts',
  first: index,
  pages: [1],
  kind: 'change',
  label: 'Modified',
  additions: 1,
  deletions: 0,
  ...overrides,
});

const makeCodeBlock = (page: number, top: number): Block => ({
  index: page,
  page,
  file: makeFile(page),
  top,
  height: 100,
});

const makeLoadingBlock = (index: number, top: number): Block => ({
  index,
  page: index,
  loading: true,
  file: makeFile(index, { path: 'doc-' + index + '.md', markdown: true }),
  top,
  height: 100,
});

const makeDocuments = (): Documents => ({
  rendered: new Set(),
  loaded: new Map(),
  measured: new WeakMap(),
  estimates: new Map(),
});

const makeRenderer = (primed: number[]): PageRenderer => ({
  preload: () => undefined,
  hasRendered: () => false,
  diffOf: () => null,
  prime: (block) => {
    primed.push(block.page);
  },
  mount: () => undefined,
  release: () => undefined,
  arrange: () => undefined,
  close: () => undefined,
});

const flushMicrotasks = async () => {
  for (let index = 0; index < 6; index++) {
    await Promise.resolve();
  }
};

let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

test('makes progress on didTimeout with zero remaining time and prunes stale prime entries', async () => {
  const scheduler = installScheduler();

  cleanup = scheduler.restore;
  const primed: number[] = [];
  const blocks = [makeCodeBlock(0, 0), makeCodeBlock(1, 200), makeCodeBlock(2, 400)];
  const cache = pageCache(async (page) => '@@ -1 +1 @@\n+line ' + page + '\n');
  const controller = new AbortController();

  const prefetcher = pagePrefetch({
    signal: controller.signal,
    cache,
    renderer: makeRenderer(primed),
    documents: makeDocuments(),
    expansions: new Map(),
    failed: new Set(),
    readers: {
      base: async () => '',
      before: async () => '',
      after: async () => '',
    },
    getBlocks: () => blocks,
    isMounted: () => false,
    isVisibleLoading: () => false,
  });

  prefetcher.update(0, 400, 1);
  prefetcher.schedule();
  await scheduler.flushFrame();
  await flushMicrotasks();

  // Zero remaining time with didTimeout=true still primes one item and reschedules.
  scheduler.flushIdle({ didTimeout: true, timeRemaining: () => 0 });
  expect(primed).toHaveLength(1);
  expect(scheduler.idleCount()).toBe(1);

  // Jumping far away prunes the remaining queued items outside the new window.
  prefetcher.update(50_000, 400, 1);
  scheduler.flushIdle({ didTimeout: true, timeRemaining: () => 0 });
  expect(primed).toHaveLength(1);
  prefetcher.close();
});

test('does not spin-loop when a page fails or when small caches evict prefetched pages', async () => {
  const scheduler = installScheduler();

  cleanup = scheduler.restore;
  const reads: number[] = [];
  const blocks = [makeCodeBlock(0, 0), makeCodeBlock(1, 200), makeCodeBlock(2, 400)];

  // Tiny 1-entry cache forces page 1 to evict page 0 while stationary.
  const cache = pageCache(
    async (page) => {
      reads.push(page);

      if (page === 0) {
        throw new Error('Persistent read error');
      }

      return 'page-' + page;
    },
    { maxEntries: 1, maxBytes: 1024 },
  );

  const controller = new AbortController();

  const prefetcher = pagePrefetch({
    signal: controller.signal,
    cache,
    renderer: makeRenderer([]),
    documents: makeDocuments(),
    expansions: new Map(),
    failed: new Set(),
    readers: {
      base: async () => '',
      before: async () => '',
      after: async () => '',
    },
    getBlocks: () => blocks,
    isMounted: () => false,
    isVisibleLoading: () => false,
  });

  prefetcher.update(0, 500, 1);
  prefetcher.schedule();

  for (let round = 0; round < 5; round++) {
    await scheduler.flushFrame();
    await flushMicrotasks();
  }

  expect(reads.filter((page) => page === 0)).toHaveLength(1);
  expect(reads.filter((page) => page === 1)).toHaveLength(1);
  expect(reads.filter((page) => page === 2)).toHaveLength(1);
  prefetcher.close();
});

test('cancels an out-of-window slow preview and adopts an in-flight preview on mount', async () => {
  const scheduler = installScheduler();

  cleanup = scheduler.restore;
  const blocks = [makeLoadingBlock(0, 0), makeLoadingBlock(1, 20_000)];
  const started: number[] = [];
  const aborted: number[] = [];
  const secondBase = Promise.withResolvers<string>();

  const cache = pageCache(async () => '@@ -1 +1 @@\n-old\n+new\n');
  const controller = new AbortController();

  const prefetcher = pagePrefetch({
    signal: controller.signal,
    cache,
    renderer: makeRenderer([]),
    documents: makeDocuments(),
    expansions: new Map(),
    failed: new Set(),
    readers: {
      base: (index, signal) => {
        started.push(index);

        if (index === 0) {
          return new Promise<string>((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              aborted.push(index);
              reject(new Error('Aborted'));
            });
          });
        }

        return secondBase.promise;
      },
      before: async () => '',
      after: async () => '',
    },
    getBlocks: () => blocks,
    isMounted: () => false,
    isVisibleLoading: () => false,
  });

  prefetcher.update(0, 500, 1);
  prefetcher.schedule();
  await scheduler.flushFrame();
  scheduler.flushIdle({ didTimeout: false, timeRemaining: () => 50 });
  expect(started).toEqual([0]);

  // Jump far away: doc 0 is cancelled even though docConcurrency (1) is full, and doc 1 starts.
  prefetcher.update(20_000, 500, 1);
  prefetcher.schedule();
  await scheduler.flushFrame();
  scheduler.flushIdle({ didTimeout: false, timeRemaining: () => 50 });
  expect(aborted).toEqual([0]);
  expect(started).toEqual([0, 1]);

  // Adopting doc 1 shares the in-flight load and survives pause().
  const mountController = new AbortController();
  const adopted = prefetcher.adoptDoc(1, mountController.signal);

  expect(adopted).toBeDefined();
  prefetcher.pause();
  secondBase.resolve('old\n');

  const view = await adopted;

  expect(view?.visible.length).toBeGreaterThan(0);
  expect(started).toEqual([0, 1]);
  prefetcher.close();
});
