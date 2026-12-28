import type { CommentPainting } from '../comments/painting.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import { dockedHeader, headerTolerance } from '../layout/reviewLayout.ts';
import type { Block, Plan } from '../layout/reviewLayout.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { ChangeMarks } from '../partMarks/changeMarks.ts';
import type { CurrentStop } from '../partMarks/currentStop.ts';
import type { SelectedButtons } from '../partMarks/selectedButtons.ts';
import type { StopDepths } from '../partMarks/stopDepths.ts';
import type { Announcing } from '../scroll/announcing.ts';
import { endKey } from '../scroll/endKey.ts';
import { passedEnd } from '../scroll/passedEnd.ts';
import { reachedDepth } from '../scroll/reachedDepth.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { BlockDrawing } from './blockDrawing.ts';
import type { NeededPages } from './neededPages.ts';
import type { PagePrefetch } from './pagePrefetch.ts';
import type { Previews } from './previews.ts';
import type { StageSwap } from './stageSwap.ts';

interface Context {
  readonly root: HTMLElement;
  readonly node: HTMLElement;
  /** Holds the header of the file at the top of the screen. */
  readonly dock: HTMLElement;
  readonly signal: AbortSignal;
  readonly laid: Pick<LaidOut, 'plan' | 'startOf'>;
  readonly mounted: MountedBlocks;
  readonly scroller: Scroller;
  readonly spot: Pick<
    ReadingSpot,
    | 'active'
    | 'checkChosen'
    | 'chosen'
    | 'current'
    | 'held'
    | 'isAtNewFile'
    | 'isInLastScreen'
    | 'letGo'
    | 'reached'
    | 'reachedDepth'
  >;
  readonly prefetcher: Pick<PagePrefetch, 'hasPrefetchedDocs' | 'schedule' | 'update'>;
  readonly needs: Pick<NeededPages, 'collect' | 'followGaps'>;
  readonly previews: Pick<Previews, 'evict' | 'takeBelow'>;
  readonly swap: Pick<StageSwap, 'cancel' | 'draw'>;
  readonly prune: BlockDrawing['prune'];
  readonly announcing: Omit<Announcing, 'passOver' | 'release' | 'showMarks'>;
  readonly reading: Pick<CurrentStop, 'now'>;
  readonly changes: Pick<ChangeMarks, 'placeFrame' | 'show' | 'takeUnmeasured'>;
  readonly depths: Pick<StopDepths, 'measure'>;
  readonly buttons: Pick<SelectedButtons, 'place'>;
  readonly comments: Pick<CommentPainting, 'focus' | 'mark' | 'place'>;
  /** Whether the review is still on the way to where the reader was in an older version. */
  readonly isReturning: () => boolean;
  /** Shows what is selected. */
  readonly paint: () => void;
  readonly noteLine: () => void;
  /** Which files were on screen at the end, once the reader leaves it. */
  readonly leftEnd: (files: readonly number[]) => void;
}

/** Draws the review at the place it is scrolled to. */
export interface ReviewDrawing {
  readonly draw: () => void;
  /** Stays at the end of the review while its last pages are drawn, until the reader does something. */
  readonly followEnd: () => void;
  /** Draws next time, also when nothing seems to have changed. */
  readonly forget: () => void;
  /** Whether what was drawn last is still where the plan has it. */
  readonly isCurrent: () => boolean;
  /** Where the review was scrolled to when it was drawn last. */
  readonly drawnTop: () => number;
  /** The pane has another size, which the next draw takes in. */
  readonly expectSize: () => void;
  readonly expectsSize: () => boolean;
  /** A block has other elements, which do not show their marks yet. */
  readonly painted: (item: Mounted) => void;
  readonly dropped: (item: Mounted) => void;
  readonly close: () => void;
}

export const reviewDrawing = ({
  root,
  node,
  dock,
  signal,
  laid,
  mounted,
  scroller,
  spot,
  prefetcher,
  needs,
  previews,
  swap,
  prune,
  announcing,
  reading,
  changes,
  depths,
  buttons,
  comments,
  isReturning,
  paint,
  noteLine,
  leftEnd,
}: Context): ReviewDrawing => {
  const { scrollPosition, seek, resize } = scroller;
  const tellEnd = passedEnd(leftEnd);

  const ends = endKey({
    root,
    signal,
    scroller,
    stayed() {
      spot.letGo();
      lastPlan = undefined;
      drawing.draw();
    },
  });

  const pending = new Set<Mounted>();
  let isScheduled = false;
  let direction: 1 | -1 = 1;
  let lastScrollTop = 0;

  let last:
    | { readonly top: number; readonly physicalTop: number; readonly height: number }
    | undefined;

  let lastPlan: Plan | undefined;
  let commentedPlan: Plan | undefined;
  let expectsSize = false;
  /** The file that the last scroll got to. */
  let scrolledTo = -1;

  /** How far below the top of the screen the header of the file is that the reader reached. */
  const depthOfReached = (top: number) => {
    const own = laid.plan.headers.find(({ index }) => index === spot.reached);

    return own ? own.top - top : Infinity;
  };

  /** Measures once after a draw, because each read during it would lay out the pages again. */
  const placeAfterDraw = () => {
    const items = changes.takeUnmeasured();

    if (items.length > 0) {
      depths.measure(items);
    }

    const stop = reading.now();

    if (stop && !spot.chosen && stop.block.index !== spot.reached) {
      spot.reached = stop.block.index;
      spot.reachedDepth = depthOfReached(scrollPosition());
    }

    announcing.tellChange();
    announcing.tellFile(spot.active());
    changes.placeFrame(stop);
    buttons.place();
  };

  const repaint = () => {
    isScheduled = false;

    if (signal.aborted || pending.size === 0) {
      pending.clear();

      return;
    }

    const items = Array.from(pending);

    pending.clear();

    const physicalTop = last?.physicalTop ?? node.scrollTop;
    const height = last?.height ?? node.clientHeight;
    const top = last?.top ?? scroller.read(physicalTop);

    scroller.during({ top, physicalTop, height }, () => {
      paint();
      changes.show(items, reading.now());
      comments.mark(items);
    });

    placeAfterDraw();
  };

  /** Whether the file that the reader scrolled to still has its header at its place on screen. */
  const isStill = (top: number, height: number) => {
    if (spot.chosen !== undefined || isReturning()) {
      return false;
    }

    const depth = depthOfReached(top);

    return depth < height && Math.abs(depth - spot.reachedDepth) < 1;
  };

  /** Finds the file that the reader has scrolled to. */
  const reach = (atTop: number, top: number, height: number) => {
    const { headers } = laid.plan;
    const maximum = scroller.maximum();
    const isAtEnd = maximum > 0 && top >= maximum - 1;
    const depth = reachedDepth({ top, maximum, height });
    const header = dockedHeader(headers, top + depth + headerTolerance);
    const file = header?.index ?? atTop;
    // Lines that open or close move the end of the review, but not the reader.
    const isStaying = !isAtEnd && isStill(top, height);

    const isInLastScreen = isAtEnd || depth > 0;
    const isOther = isAtEnd || file !== scrolledTo;

    spot.isInLastScreen = isInLastScreen;
    spot.isAtNewFile = isInLastScreen && isOther && !isStaying;
    scrolledTo = file;

    if (isStaying) {
      return;
    }

    spot.reached = file;
    spot.reachedDepth = header ? header.top - top : 0;
  };

  const drawVisible = (docked: Block, top: number, physicalTop: number, height: number) => {
    const view = { top, height };

    scroller.during({ ...view, physicalTop }, () => {
      const drawnFor = laid.plan;
      let visible = docked;
      let needed = needs.collect(visible, view, direction);
      const shift = top - physicalTop;

      prefetcher.update(top, height, direction);
      previews.evict(needed);

      // Dropping a preview makes a new plan, and changes are found by the blocks of that plan.
      if (laid.plan !== drawnFor) {
        visible = dockedHeader(laid.plan.headers, top + headerTolerance) ?? docked;
        needed = needs.collect(visible, view, direction);
      }

      needs.followGaps(needed, direction);
      swap.draw(needed, visible, view, shift);

      pending.forEach(announcing.add);
      pending.clear();

      if (commentedPlan !== laid.plan) {
        commentedPlan = laid.plan;
        comments.place();
      }

      // Nothing has scrolled under the header yet.
      dock.toggleAttribute('data-at-start', top <= laid.startOf(visible.index) + 1);

      spot.current = visible.index;
      reach(visible.index, top, height);
      announcing.tellChange();

      if (!announcing.isHeldBack()) {
        tellEnd({ top, maximum: scroller.maximum(), headers: laid.plan.headers });
      }

      paint();
      comments.mark(Array.from(mounted.values()));

      prefetcher.schedule();

      noteLine();
    });

    placeAfterDraw();
    comments.focus();
  };

  const updateScroll = (top: number) => {
    if (top !== lastScrollTop) {
      direction = top > lastScrollTop ? 1 : -1;
      lastScrollTop = top;
    }

    if (spot.held !== undefined && spot.held.scroll !== top) {
      spot.held = undefined;
    }
  };

  const drawing: ReviewDrawing = {
    draw(): void {
      spot.checkChosen();

      const previousScale = scroller.scale();
      const previousTop = scrollPosition();

      resize(expectsSize);
      expectsSize = false;

      if (previousScale !== scroller.scale()) {
        seek(previousTop);
      }

      let physicalTop = node.scrollTop;
      const height = node.clientHeight;
      let top = scroller.read(physicalTop);
      const isSameView = top === last?.top && height === last.height;

      if (isSameView && laid.plan === lastPlan && !prefetcher.hasPrefetchedDocs()) {
        return;
      }

      updateScroll(top);

      if (previews.takeBelow(top, height)) {
        physicalTop = node.scrollTop;
        top = scroller.read(physicalTop);
      }

      if (ends.goOn()) {
        physicalTop = node.scrollTop;
        top = scroller.read(physicalTop);
        updateScroll(top);
      }

      const visible = dockedHeader(laid.plan.headers, top + headerTolerance);

      last = { top, physicalTop, height };
      lastPlan = laid.plan;

      if (visible === undefined) {
        swap.cancel();
        prune(new Set());
        spot.current = -1;
        spot.reached = -1;
        announcing.forget();

        return;
      }

      drawVisible(visible, top, physicalTop, height);
    },
    followEnd: ends.follow,
    forget(): void {
      lastPlan = undefined;
    },
    isCurrent: () => laid.plan === lastPlan,
    drawnTop: () => last?.top ?? -1,
    expectSize(): void {
      expectsSize = true;
    },
    expectsSize: () => expectsSize,
    painted(item): void {
      if (scroller.isDrawing()) {
        announcing.add(item);

        return;
      }

      pending.add(item);

      if (!isScheduled) {
        isScheduled = true;
        queueMicrotask(repaint);
      }
    },
    dropped(item): void {
      pending.delete(item);
    },
    close(): void {
      pending.clear();
    },
  };

  return drawing;
};
