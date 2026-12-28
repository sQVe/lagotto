import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import { isNear } from './neededPages.ts';
import type { NeededPages } from './neededPages.ts';
import type { Stage } from './stage.ts';

type Key = ReturnType<typeof blockKey>;

interface Context {
  readonly laid: Pick<LaidOut, 'plan'>;
  readonly needs: Pick<NeededPages, 'cancelIdle' | 'unreadIn'>;
  readonly stage: Pick<Stage, 'place' | 'sync'>;
  /** Takes away all blocks except these. */
  readonly prune: (needed: ReadonlySet<Key>) => void;
  readonly annotate: (added: ReturnType<Stage['sync']>) => void;
  /** The page of the comment being written, which stays drawn. */
  readonly writtenPage: () => Block | undefined;
  readonly actions: {
    /** Nothing waits to be shown any more, so what was put off can go on in the next frame. */
    readonly settled: () => void;
    /** The new place is on screen. */
    readonly shown: () => void;
    /** The reader scrolled on while the new place was being read. */
    readonly scrolled: () => void;
  };
}

/** Keeps the last code in view during a fast scroll, until the pages of the new place are read. */
export interface StageSwap {
  readonly draw: (
    needed: ReadonlySet<Block>,
    visible: Block,
    view: { readonly top: number; readonly height: number },
    shift: number,
  ) => void;
  /** Whether pages wait to be shown. */
  readonly isWaiting: () => boolean;
  /** Puts off a scroll while pages wait. Says whether it did. */
  readonly putOff: () => boolean;
  /** Runs what the reader’s own scroll asks for, during which the last code can stay. */
  readonly whileScrolling: (action: () => void) => void;
  /** Shows the new place once it is read. */
  readonly finish: () => void;
  readonly cancel: () => void;
  /** The drawn pages keep their places in the new plan. */
  readonly keepStage: () => void;
}

const holdLimit = 300;

export const stageSwap = ({
  laid,
  needs,
  stage,
  prune,
  annotate,
  writtenPage,
  actions,
}: Context): StageSwap => {
  /** What the stage shows, until the pages of a new place are read. */
  let staged = { keys: new Set<Key>(), plan: laid.plan, shift: 0 };
  let swap: { readonly unread: () => boolean; readonly show: () => void } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let isBehind = false;
  let isScrolling = false;

  const cancel = () => {
    clearTimeout(timer);
    timer = undefined;
    swap = undefined;
    isBehind = false;
    actions.settled();
  };

  const canKeepStage = (keys: ReadonlySet<Key>, shift: number): boolean => {
    const isScroll = isScrolling || swap !== undefined;

    if (!isScroll || staged.keys.size === 0) {
      return false;
    }

    // Pages that stay but get another place would move on the stage before it does.
    const isStill = staged.plan === laid.plan && staged.shift === shift;

    return isStill || !Array.from(keys).some((id) => staged.keys.has(id));
  };

  const showSwap = () => {
    const show = swap?.show;
    const wasBehind = isBehind;

    cancel();
    show?.();
    actions.shown();

    if (wasBehind) {
      actions.scrolled();
    }
  };

  return {
    draw(needed, visible, view, shift): void {
      const keys = new Set(Array.from(needed, blockKey));
      const unread = needs.unreadIn(needed, view);

      const show = () => {
        prune(keys);

        // The header of the file in view is in the dock, and its place can be far above.
        const inUse = writtenPage();

        const inCanvas = Array.from(needed).filter((block) => {
          const isFar = block === inUse && !isNear(block, view);

          return block !== visible && !isFar;
        });

        stage.place(inCanvas, view, shift);
        staged = { keys, plan: laid.plan, shift };
      };

      if (unread() && canKeepStage(keys, shift)) {
        prune(new Set([...staged.keys, ...keys]));
        swap = { unread, show };

        // A slower read shows that it loads.
        timer ??= setTimeout(showSwap, holdLimit);

        annotate(stage.sync(needed, visible, shift));

        return;
      }

      cancel();
      prune(keys);
      annotate(stage.sync(needed, visible, shift));
      show();
    },
    isWaiting: () => swap !== undefined,
    putOff(): boolean {
      if (!swap) {
        return false;
      }

      isBehind = true;
      needs.cancelIdle();

      return true;
    },
    whileScrolling(action): void {
      isScrolling = true;

      try {
        action();
      } finally {
        isScrolling = false;
      }
    },
    finish(): void {
      if (swap?.unread() === false) {
        showSwap();
      }
    },
    cancel,
    keepStage(): void {
      staged = { ...staged, plan: laid.plan };
    },
  };
};
