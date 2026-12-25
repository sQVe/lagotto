import type { Mounted } from '../mounted.ts';
import type { PagePrefetch } from './pagePrefetch.ts';

interface Context {
  readonly prefetcher: Pick<PagePrefetch, 'pause' | 'schedule'>;
  /** A block that was loading is done, also when it could not load. */
  readonly settled: () => void;
}

/** Counts what loads on screen, which comes before what is read ahead. */
export interface Foreground {
  readonly start: (item: Mounted) => void;
  readonly finish: (item: Mounted) => void;
  readonly isBusy: () => boolean;
}

export const foreground = ({ prefetcher, settled }: Context): Foreground => {
  let loading = 0;

  return {
    start(item): void {
      if (item.loading === true) {
        return;
      }

      item.loading = true;
      loading++;
      prefetcher.pause();
    },
    finish(item): void {
      if (item.loading !== true) {
        return;
      }

      item.loading = false;
      settled();
      loading = Math.max(0, loading - 1);

      if (loading === 0) {
        prefetcher.schedule();
      }
    },
    isBusy: () => loading > 0,
  };
};
