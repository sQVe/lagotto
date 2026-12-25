import type { LaidOut } from '../layout/laidOut.ts';
import { locate } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import { loadDocument, loadPictures } from '../prose/prose.ts';
import type { DocumentView } from '../prose/prose.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { Read } from '../selection/copiedText.ts';
import { overscan } from './neededPages.ts';
import type { PageCache } from './pageCache.ts';
import type { PagePrefetch } from './pagePrefetch.ts';

interface Context {
  readonly signal: AbortSignal;
  readonly laid: Pick<LaidOut, 'plan' | 'renew'>;
  readonly scroller: Pick<Scroller, 'resize' | 'scale' | 'seek'>;
  readonly cache: Pick<PageCache, 'load'>;
  readonly prefetcher: Pick<PagePrefetch, 'adoptDoc' | 'hasPrefetchedDocs' | 'takeDoc'>;
  readonly documents: Pick<Documents, 'loaded'>;
  /** The rows of each document that the reader opened, by their place. */
  readonly expansions: ReadonlyMap<number, Set<number>>;
  readonly readers: { readonly base: Read; readonly before: Read; readonly after: Read };
  readonly actions: {
    readonly added: (index: number, view: DocumentView) => void;
    readonly dropped: (index: number, view: DocumentView) => void;
    readonly refreshHeader: (index: number) => void;
    /** Lays out and draws a file again. */
    readonly refresh: (index: number) => void;
  };
}

/** Loads the previews of documents and pictures, and drops those that are not needed. */
export interface Previews {
  readonly load: (block: Block, ending: AbortSignal) => Promise<DocumentView>;
  /** Drops the oldest previews out of view, when there are too many. */
  readonly evict: (needed: ReadonlySet<Block>) => void;
  /** Puts previews that were read ahead in the review, when they are below the screen. */
  readonly takeBelow: (top: number, viewHeight: number) => boolean;
  /** Reads a rendered document that is off screen. */
  readonly read: (index: number) => Promise<void>;
}

const mostLoaded = 64;

export const previews = ({
  signal,
  laid,
  scroller,
  cache,
  prefetcher,
  documents,
  expansions,
  readers: { base, before, after },
  actions,
}: Context): Previews => {
  const { loaded } = documents;

  const load = ({ index, file }: Block, ending: AbortSignal) => {
    const preloaded = prefetcher.adoptDoc(index, ending);

    if (preloaded) {
      return preloaded;
    }

    if (file.picture === true) {
      return loadPictures(index, before, after, ending);
    }

    return loadDocument(index, file, base, cache.load, ending, expansions.get(index));
  };

  const add = (index: number, view: DocumentView) => {
    loaded.set(index, view);
    actions.added(index, view);
  };

  return {
    load,
    evict(needed): void {
      if (loaded.size <= mostLoaded) {
        return;
      }

      let evicted = false;
      const inView = new Set(Array.from(needed, (block) => block.index));

      for (const [index, view] of loaded) {
        if (loaded.size <= mostLoaded) {
          break;
        }

        if (!inView.has(index)) {
          loaded.delete(index);
          actions.dropped(index, view);
          evicted = true;
        }
      }

      if (evicted) {
        laid.renew();
        scroller.resize(true);
      }
    },
    takeBelow(top, viewHeight): boolean {
      const { blocks } = laid.plan;

      if (!prefetcher.hasPrefetchedDocs() || blocks.length === 0) {
        return false;
      }

      const bottom = top + viewHeight;
      const first = locate(blocks, bottom);
      const last = Math.min(blocks.length - 1, locate(blocks, bottom + overscan.ahead));
      const taken: number[] = [];

      for (const block of blocks.slice(first, last + 1)) {
        if (block.loading !== true || block.top < bottom) {
          continue;
        }

        const view = prefetcher.takeDoc(block.index);

        if (view) {
          add(block.index, view);
          taken.push(block.index);
        }
      }

      if (taken.length === 0) {
        return false;
      }

      const previousScale = scroller.scale();

      laid.renew();
      scroller.resize(true);

      if (previousScale !== scroller.scale()) {
        scroller.seek(top);
      }

      taken.forEach(actions.refreshHeader);

      return true;
    },
    async read(index): Promise<void> {
      const block = laid.plan.blocks.find(
        (other) => other.index === index && other.loading === true,
      );

      const fetched = block && prefetcher.takeDoc(index);
      const loading = fetched ?? (block && load(block, signal));
      const [view] = await Promise.allSettled([loading]);

      if (view.status === 'fulfilled' && view.value && !loaded.has(index)) {
        add(index, view.value);
        actions.refresh(index);
      }
    },
  };
};
