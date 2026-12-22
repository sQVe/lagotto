import type { PageCache } from './pageCache.ts';
import type { PageRenderer } from './pageRenderer.ts';
import { loadDocument, loadPictures } from './prose.ts';
import type { DocumentView } from './prose.ts';
import { locate } from './reviewLayout.ts';
import type { Block, Documents } from './reviewLayout.ts';
import type { Read } from './selection.ts';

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

export interface PagePrefetch {
  readonly update: (top: number, height: number, direction: 1 | -1) => void;
  readonly schedule: () => void;
  readonly hasPrefetchedDocs: () => boolean;
  readonly takeDoc: (index: number) => DocumentView | undefined;
  readonly close: () => void;
}

type IdleHandle = number | ReturnType<typeof setTimeout>;

const margins = { behind: 1400, ahead: 3600 };
const pageLimit = 16;
const docLimit = 4;
const pageBatch = 8;
const docConcurrency = 1;
const storedDocLimit = 48;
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

const cancelOutside = (active: Map<number, AbortController>, desired: Set<number>) => {
  for (const [id, task] of active) {
    if (!desired.has(id)) {
      task.abort();
      active.delete(id);
    }
  }
};

const isCodeBlock = (block: Block): boolean => {
  const isBody = block.page >= 0 && block.row === undefined;

  return isBody && block.loading !== true;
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
  const activeDocs = new Map<number, AbortController>();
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

  const selectDocTargets = (blocks: Block[]): Block[] => {
    const { first, last, center } = windowBounds(blocks, view);
    const targets: Block[] = [];

    for (let index = first; index <= last; index++) {
      const block = blocks[index];

      if (block?.loading !== true || isMounted(block)) {
        continue;
      }

      const loaded = documents.loaded.has(block.index) || storedDocs.has(block.index);

      if (!loaded && !failed.has(block.index)) {
        targets.push(block);
      }
    }

    targets.sort(
      (a, b) => Math.abs(a.top + a.height / 2 - center) - Math.abs(b.top + b.height / 2 - center),
    );

    return targets.slice(0, docLimit);
  };

  const selectCodeTargets = (blocks: Block[]): Block[] => {
    const { first, last, center } = windowBounds(blocks, view);
    const targets: Block[] = [];

    for (let index = first; index <= last; index++) {
      const block = blocks[index];

      if (!block || !isCodeBlock(block) || isMounted(block)) {
        continue;
      }

      const uncached = cache.peek(block.page) === undefined && !renderer.hasRendered(block.page);

      if (uncached) {
        targets.push(block);
      }
    }

    targets.sort(
      (a, b) => Math.abs(a.top + a.height / 2 - center) - Math.abs(b.top + b.height / 2 - center),
    );

    return targets.slice(0, pageLimit);
  };

  const drainPrimeQueue = (deadline?: IdleDeadline): boolean => {
    while (primeQueue.length > 0) {
      if (deadline && deadline.timeRemaining() < idleTimeSlice) {
        return false;
      }

      const item = primeQueue.shift();

      if (item) {
        renderer.prime(item.block, item.text);
      }
    }

    return true;
  };

  const startDocPrefetch = (block: Block, onDone: () => void) => {
    const task = new AbortController();
    const { index, file } = block;

    activeDocs.set(index, task);

    const load =
      file.picture === true
        ? loadPictures(index, readers.before, readers.after, task.signal)
        : loadDocument(index, file, readers.base, cache.load, task.signal, expansions.get(index));

    load
      .then((loaded) => {
        const usable = !signal.aborted && !task.signal.aborted;

        if (usable && !documents.loaded.has(index)) {
          rememberDoc(index, loaded);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (activeDocs.get(index) === task) {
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

    if (!drainPrimeQueue(deadline)) {
      reschedule();

      return;
    }

    const blocks = getBlocks();

    if (activeDocs.size >= docConcurrency || blocks.length === 0) {
      return;
    }

    if (deadline && deadline.timeRemaining() < idleTimeSlice) {
      reschedule();

      return;
    }

    const chosen = selectDocTargets(blocks);

    cancelOutside(activeDocs, new Set(chosen.map((block) => block.index)));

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

  const startPagePrefetch = (block: Block, onDone: () => void) => {
    const task = new AbortController();

    activePages.set(block.page, task);

    cache
      .prefetch(block.page, task.signal)
      .then((text) => {
        const usable = !signal.aborted && !task.signal.aborted;

        if (text !== undefined && usable) {
          primeQueue.push({ block, text });
          triggerIdle();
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

    const chosen = selectCodeTargets(blocks);

    cancelOutside(activePages, new Set(chosen.map((block) => block.page)));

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

  const close = () => {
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

    primeQueue.length = 0;

    for (const task of activePages.values()) {
      task.abort();
    }

    for (const task of activeDocs.values()) {
      task.abort();
    }

    activePages.clear();
    activeDocs.clear();
    storedDocs.clear();
  };

  return { update, schedule: triggerPrefetch, hasPrefetchedDocs, takeDoc, close };
};
