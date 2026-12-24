import { isGap, locate } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import { loadDocument, loadPictures } from '../prose/prose.ts';
import type { DocumentView } from '../prose/prose.ts';
import type { Read } from '../selection/copiedText.ts';
import type { PageCache } from './pageCache.ts';
import type { PageRenderer } from './pageRenderer/pageRenderer.ts';

interface PrefetchOptions {
  readonly signal: AbortSignal;
  readonly cache: PageCache;
  readonly renderer: PageRenderer;
  readonly documents: Documents;
  readonly expansions: ReadonlyMap<number, Set<number>>;
  readonly failed: ReadonlySet<number>;
  readonly readers: { readonly base: Read; readonly before: Read; readonly after: Read };
  readonly getBlocks: () => Block[];
  readonly isMounted: (block: Block) => boolean;
  readonly isVisibleLoading: () => boolean;
}

interface ActiveDoc {
  readonly controller: AbortController;
  readonly promise: Promise<DocumentView>;
  adopted: boolean;
}

export interface PagePrefetch {
  readonly update: (top: number, height: number, direction: 1 | -1) => void;
  readonly schedule: () => void;
  readonly pause: () => void;
  readonly hasPrefetchedDocs: () => boolean;
  readonly takeDoc: (index: number) => DocumentView | undefined;
  readonly adoptDoc: (index: number, signal: AbortSignal) => Promise<DocumentView> | undefined;
  readonly close: () => void;
}

type IdleHandle = number | ReturnType<typeof setTimeout>;

const margins = { behind: 1400, ahead: 3600 };
const pageLimit = 16;
const docLimit = 4;
const pageBatch = 8;
const docConcurrency = 1;
const storedDocLimit = 48;
const primeQueueLimit = 32;
const idleTimeout = 120;
const idleFallbackDelay = 16;
const idleTimeSlice = 6;

const scheduleIdle = (callback: (deadline?: IdleDeadline) => void): IdleHandle => {
  if (typeof globalThis.requestIdleCallback === 'function') {
    return globalThis.requestIdleCallback(callback, { timeout: idleTimeout });
  }

  return globalThis.setTimeout(() => {
    callback(undefined);
  }, idleFallbackDelay);
};

const cancelIdle = (handle: IdleHandle) => {
  if (typeof globalThis.cancelIdleCallback === 'function' && typeof handle === 'number') {
    globalThis.cancelIdleCallback(handle);
  } else {
    globalThis.clearTimeout(handle);
  }
};

const pruneAttempts = (attempted: Set<number>, windowIds: Set<number>) => {
  for (const id of attempted) {
    if (!windowIds.has(id)) {
      attempted.delete(id);
    }
  }
};

const isCodeBlock = (block: Block): boolean => {
  const isBody = block.page >= 0 && block.row === undefined;

  return isBody && block.loading !== true && !isGap(block);
};

const windowBounds = (
  blocks: Block[],
  view: { readonly top: number; readonly height: number; readonly direction: 1 | -1 },
) => {
  const above = view.direction < 0 ? margins.ahead : margins.behind;
  const below = view.direction > 0 ? margins.ahead : margins.behind;
  const first = locate(blocks, view.top - above);
  const last = Math.min(blocks.length - 1, locate(blocks, view.top + view.height + below));

  return { first, last, center: view.top + view.height / 2 };
};

const shouldYieldIdle = (deadline: IdleDeadline | undefined, processed: number): boolean => {
  if (!deadline || deadline.timeRemaining() >= idleTimeSlice) {
    return false;
  }

  return !deadline.didTimeout || processed > 0;
};

const followAdopted = (entry: ActiveDoc, signal: AbortSignal): Promise<DocumentView> => {
  if (signal.aborted) {
    entry.controller.abort();

    return Promise.reject(new Error('Preview aborted'));
  }

  const { promise, resolve, reject } = Promise.withResolvers<DocumentView>();

  const cancel = () => {
    entry.controller.abort();
    reject(new Error('Preview aborted'));
  };

  signal.addEventListener('abort', cancel, { once: true });

  entry.promise
    .then((loaded) => {
      signal.removeEventListener('abort', cancel);

      if (!signal.aborted) {
        resolve(loaded);
      }
    })
    .catch((error: unknown) => {
      signal.removeEventListener('abort', cancel);

      if (!signal.aborted) {
        reject(error);
      }
    });

  return promise;
};

export const pagePrefetch = ({
  signal,
  cache,
  renderer,
  documents,
  expansions,
  failed,
  readers,
  getBlocks,
  isMounted,
  isVisibleLoading,
}: PrefetchOptions): PagePrefetch => {
  const storedDocs = new Map<number, DocumentView>();
  const activePages = new Map<number, AbortController>();
  const activeDocs = new Map<number, ActiveDoc>();
  const attemptedPages = new Set<number>();
  const attemptedDocs = new Set<number>();
  const primeQueue: { readonly block: Block; readonly text: string }[] = [];

  let frameHandle: number | undefined;
  let timerHandle: ReturnType<typeof setTimeout> | undefined;
  let idleHandle: IdleHandle | undefined;

  let view: { top: number; height: number; direction: 1 | -1 } = {
    top: 0,
    height: 0,
    direction: 1,
  };

  const canRun = () => !signal.aborted && !isVisibleLoading();

  const rememberDoc = (index: number, loaded: DocumentView) => {
    storedDocs.delete(index);
    storedDocs.set(index, loaded);

    if (storedDocs.size > storedDocLimit) {
      const oldest = storedDocs.keys().next().value;

      if (oldest !== undefined) {
        storedDocs.delete(oldest);
      }
    }
  };

  const cancelOutsidePages = (desired: Set<number>) => {
    for (const [page, task] of activePages) {
      if (!desired.has(page)) {
        activePages.delete(page);
        attemptedPages.delete(page);
        task.abort();
      }
    }
  };

  const cancelOutsideDocs = (desired: Set<number>) => {
    for (const [index, entry] of activeDocs) {
      if (!entry.adopted && !desired.has(index)) {
        activeDocs.delete(index);
        attemptedDocs.delete(index);
        entry.controller.abort();
      }
    }
  };

  const selectDocTargets = (blocks: Block[]): { chosen: Block[]; windowIds: Set<number> } => {
    const { first, last, center } = windowBounds(blocks, view);
    const windowIds = new Set<number>();
    const targets: Block[] = [];

    for (let index = first; index <= last; index++) {
      const block = blocks[index];

      if (block?.loading !== true) {
        continue;
      }

      windowIds.add(block.index);

      if (isMounted(block) || attemptedDocs.has(block.index)) {
        continue;
      }

      const loaded = documents.loaded.has(block.index) || storedDocs.has(block.index);

      if (!loaded && !failed.has(block.index)) {
        targets.push(block);
      }
    }

    pruneAttempts(attemptedDocs, windowIds);

    targets.sort(
      (a, b) => Math.abs(a.top + a.height / 2 - center) - Math.abs(b.top + b.height / 2 - center),
    );

    return { chosen: targets.slice(0, docLimit), windowIds };
  };

  const selectCodeTargets = (blocks: Block[]): { chosen: Block[]; windowIds: Set<number> } => {
    const { first, last, center } = windowBounds(blocks, view);
    const windowIds = new Set<number>();
    const targets: Block[] = [];

    for (let index = first; index <= last; index++) {
      const block = blocks[index];

      if (!block || !isCodeBlock(block)) {
        continue;
      }

      windowIds.add(block.page);

      if (isMounted(block) || attemptedPages.has(block.page)) {
        continue;
      }

      const uncached = cache.peek(block.page) === undefined && !renderer.hasRendered(block.page);

      if (uncached) {
        targets.push(block);
      }
    }

    pruneAttempts(attemptedPages, windowIds);

    targets.sort(
      (a, b) => Math.abs(a.top + a.height / 2 - center) - Math.abs(b.top + b.height / 2 - center),
    );

    return { chosen: targets.slice(0, pageLimit), windowIds };
  };

  const prunePrimeQueue = (blocks: Block[]) => {
    if (primeQueue.length === 0 || blocks.length === 0) {
      return;
    }

    const { first, last } = windowBounds(blocks, view);
    const nearby = new Set<number>();

    for (let index = first; index <= last; index++) {
      const block = blocks[index];

      if (block && isCodeBlock(block)) {
        nearby.add(block.page);
      }
    }

    let kept = 0;

    for (const item of primeQueue) {
      if (nearby.has(item.block.page)) {
        primeQueue[kept] = item;
        kept++;
      }
    }

    primeQueue.length = kept;
  };

  const drainPrimeQueue = (blocks: Block[], deadline?: IdleDeadline): number => {
    prunePrimeQueue(blocks);
    let processed = 0;

    while (primeQueue.length > 0) {
      if (shouldYieldIdle(deadline, processed)) {
        return processed;
      }

      const item = primeQueue.shift();

      if (item) {
        renderer.prime(item.block, item.text);
        processed++;
      }
    }

    return processed;
  };

  const startDocPrefetch = (block: Block, onDone: () => void) => {
    const controller = new AbortController();
    const { index, file } = block;

    attemptedDocs.add(index);

    const promise =
      file.picture === true
        ? loadPictures(index, readers.before, readers.after, controller.signal)
        : loadDocument(
            index,
            file,
            readers.base,
            cache.load,
            controller.signal,
            expansions.get(index),
          );

    const entry: ActiveDoc = { controller, promise, adopted: false };

    activeDocs.set(index, entry);

    promise
      .then((loaded) => {
        const usable = !signal.aborted && !controller.signal.aborted;

        if (usable && !entry.adopted && !documents.loaded.has(index)) {
          rememberDoc(index, loaded);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (activeDocs.get(index) === entry) {
          activeDocs.delete(index);
        }

        onDone();
      })
      .catch(() => undefined);
  };

  const runIdle = (deadline?: IdleDeadline) => {
    idleHandle = undefined;

    if (!canRun()) {
      return;
    }

    const reschedule = () => {
      if (idleHandle === undefined && canRun()) {
        idleHandle = scheduleIdle(runIdle);
      }
    };

    const blocks = getBlocks();
    const processed = drainPrimeQueue(blocks, deadline);

    if (primeQueue.length > 0) {
      reschedule();

      return;
    }

    if (blocks.length === 0) {
      return;
    }

    const { chosen, windowIds } = selectDocTargets(blocks);

    cancelOutsideDocs(windowIds);

    if (activeDocs.size >= docConcurrency || chosen.length === 0) {
      return;
    }

    if (shouldYieldIdle(deadline, processed)) {
      reschedule();

      return;
    }

    for (const block of chosen) {
      if (activeDocs.size >= docConcurrency) {
        break;
      }

      if (!activeDocs.has(block.index)) {
        startDocPrefetch(block, reschedule);
      }
    }
  };

  const triggerIdle = () => {
    if (idleHandle === undefined && canRun()) {
      idleHandle = scheduleIdle(runIdle);
    }
  };

  const enqueuePrime = (block: Block, text: string) => {
    primeQueue.push({ block, text });

    if (primeQueue.length > primeQueueLimit) {
      primeQueue.splice(0, primeQueue.length - primeQueueLimit);
    }

    triggerIdle();
  };

  const startPagePrefetch = (block: Block, onDone: () => void) => {
    const task = new AbortController();

    attemptedPages.add(block.page);
    activePages.set(block.page, task);

    cache
      .prefetch(block.page, task.signal)
      .then((text) => {
        const usable = !signal.aborted && !task.signal.aborted;

        if (text !== undefined && usable) {
          enqueuePrime(block, text);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (activePages.get(block.page) === task) {
          activePages.delete(block.page);
        }

        onDone();
      })
      .catch(() => undefined);
  };

  const runCodePrefetch = () => {
    timerHandle = undefined;
    const blocks = getBlocks();

    if (!canRun() || blocks.length === 0) {
      return;
    }

    const reschedule = () => {
      const busy = frameHandle !== undefined || timerHandle !== undefined;

      if (busy || !canRun()) {
        return;
      }

      // Defer prefetch past the current animation frame so it never delays painting visible code.
      frameHandle = requestAnimationFrame(() => {
        frameHandle = undefined;

        if (canRun()) {
          timerHandle = globalThis.setTimeout(runCodePrefetch, 0);
        }
      });
    };

    const { chosen, windowIds } = selectCodeTargets(blocks);

    cancelOutsidePages(windowIds);

    let started = 0;

    for (const block of chosen) {
      if (activePages.size >= pageBatch || started >= pageBatch) {
        break;
      }

      if (!activePages.has(block.page)) {
        started++;
        startPagePrefetch(block, reschedule);
      }
    }

    triggerIdle();
  };

  const triggerPrefetch = () => {
    const busy = frameHandle !== undefined || timerHandle !== undefined;

    if (busy || !canRun()) {
      return;
    }

    // Defer prefetch past the current animation frame so it never delays painting visible code.
    frameHandle = requestAnimationFrame(() => {
      frameHandle = undefined;

      if (canRun()) {
        timerHandle = globalThis.setTimeout(runCodePrefetch, 0);
      }
    });
  };

  const pause = () => {
    if (frameHandle !== undefined) {
      cancelAnimationFrame(frameHandle);
      frameHandle = undefined;
    }

    if (timerHandle !== undefined) {
      globalThis.clearTimeout(timerHandle);
      timerHandle = undefined;
    }

    if (idleHandle !== undefined) {
      cancelIdle(idleHandle);
      idleHandle = undefined;
    }

    for (const [page, task] of activePages) {
      activePages.delete(page);
      attemptedPages.delete(page);
      task.abort();
    }

    for (const [index, entry] of activeDocs) {
      if (!entry.adopted) {
        activeDocs.delete(index);
        attemptedDocs.delete(index);
        entry.controller.abort();
      }
    }
  };

  const update = (top: number, height: number, direction: 1 | -1) => {
    view = { top, height, direction };
  };

  const hasPrefetchedDocs = () => storedDocs.size > 0;

  const takeDoc = (index: number): DocumentView | undefined => {
    const loaded = storedDocs.get(index);

    if (loaded) {
      storedDocs.delete(index);
    }

    return loaded;
  };

  const adoptDoc = (
    index: number,
    callerSignal: AbortSignal,
  ): Promise<DocumentView> | undefined => {
    const completed = takeDoc(index);

    if (completed) {
      return Promise.resolve(completed);
    }

    const active = activeDocs.get(index);

    if (!active) {
      return undefined;
    }

    active.adopted = true;

    return followAdopted(active, callerSignal);
  };

  const close = () => {
    pause();
    primeQueue.length = 0;

    for (const entry of activeDocs.values()) {
      entry.controller.abort();
    }

    activeDocs.clear();
    storedDocs.clear();
    attemptedPages.clear();
    attemptedDocs.clear();
  };

  return { update, schedule: triggerPrefetch, pause, hasPrefetchedDocs, takeDoc, adoptDoc, close };
};
