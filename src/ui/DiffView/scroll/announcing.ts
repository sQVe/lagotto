import { isPending } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { ChangeMarks } from '../partMarks/changeMarks.ts';
import type { Chosen, CurrentStop } from '../partMarks/currentStop.ts';
import type { ReadingSpot } from './readingSpot.ts';

interface Context {
  readonly root: HTMLElement;
  readonly mounted: MountedBlocks;
  readonly spot: Pick<ReadingSpot, 'chosen'>;
  readonly reading: Pick<CurrentStop, 'chosen' | 'now'>;
  readonly changes: Pick<ChangeMarks, 'show'>;
  readonly report: {
    readonly active: (index: number) => void;
    readonly reached: (index: number, line: number, removed: boolean) => void;
  };
}

/** Tells the rest of the page which file and change the reader is at. */
export interface Announcing {
  /** Whether an older version is still on screen in its place, or a newer one takes over. */
  readonly isHeldBack: () => boolean;
  readonly tellFile: (index: number) => void;
  /** Marks the current change on the drawn pages, and tells when the reader went to another one. */
  readonly tellChange: () => void;
  /** Shows other marks on all drawn pages, and the current change with them. */
  readonly showMarks: () => void;
  /** Tells nothing about the chosen change, because the reader did not go there. */
  readonly passOver: () => void;
  /** A block came on the page and does not show its marks yet. */
  readonly add: (item: Mounted) => void;
  /** The review has no files now. */
  readonly forget: () => void;
  /** This version is on screen from now on. */
  readonly release: () => void;
}

export const announcing = ({
  root,
  mounted,
  spot,
  reading,
  changes,
  report,
}: Context): Announcing => {
  let told = -1;
  /** The current file, until this version is on screen. On the way there, others are for a moment. */
  let untold: number | undefined;
  let announced: Chosen | undefined;
  let marked: Stop | undefined;
  let fresh: Mounted[] = [];

  const isHeldBack = () => 'waiting' in root.dataset || 'leaving' in root.dataset;

  const tellFile = (index: number) => {
    if (isHeldBack()) {
      untold = index;
    } else if (told !== index) {
      told = index;
      report.active(told);
    }
  };

  return {
    isHeldBack,
    tellFile,
    tellChange(): void {
      const stop = reading.chosen();
      const now = reading.now();

      // A page drawn later marks itself.
      if (now?.block !== marked?.block || now?.row !== marked?.row) {
        marked = now;
        changes.show(mounted.values(), now);
      } else if (fresh.length > 0) {
        changes.show(fresh, now);
      }

      fresh = [];

      if (stop && !isPending(stop) && announced !== spot.chosen) {
        announced = spot.chosen;
        report.reached(stop.block.index, stop.removed ?? stop.line, stop.removed !== undefined);
      }
    },
    showMarks(): void {
      marked = reading.now();
      changes.show(mounted.values(), marked);
      fresh = [];
    },
    passOver(): void {
      announced = spot.chosen;
    },
    add(item): void {
      fresh.push(item);
    },
    forget(): void {
      told = -1;
      untold = undefined;
      fresh = [];
    },
    release(): void {
      delete root.dataset.waiting;

      if (untold !== undefined) {
        tellFile(untold);
      }
    },
  };
};
