import type { From, Gaps } from '../gaps/gaps.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import { blockKey, isGap } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import type { Mounted, MountedBlocks } from '../mounted.ts';
import type { Row } from '../prose/markdown.ts';
import { reveal, rowsToOpen } from '../prose/prose.ts';
import { keptView } from '../scroll/keptView.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import type { Scroller } from '../scroll/scroller.ts';
import type { ShownLines } from './shownLines.ts';

type Key = ReturnType<typeof blockKey>;

interface Context {
  readonly node: HTMLElement;
  readonly laid: Pick<LaidOut, 'plan' | 'startOf'>;
  readonly mounted: MountedBlocks;
  readonly gaps: Pick<Gaps, 'closeAll' | 'open' | 'openAll' | 'partsOf'>;
  readonly documents: Pick<Documents, 'loaded' | 'rendered'>;
  /** The rows of each document that the reader opened, by their place. */
  readonly expansions: Map<number, Set<number>>;
  readonly shown: Pick<ShownLines, 'of'>;
  readonly spot: Pick<ReadingSpot, 'checkChosen' | 'pin' | 'pinned' | 'stopSettling'>;
  readonly scroller: Pick<Scroller, 'scrollPosition' | 'seek'>;
  /** Whether the code on screen is drawn at its real height. */
  readonly isDrawn: () => boolean;
  readonly draw: () => void;
  readonly drawGap: (item: Mounted) => void;
  readonly refreshHeader: (index: number) => void;
  /** Lays the review out again. */
  readonly showFiles: () => void;
  /** Draws a document again. */
  readonly refresh: (index: number, hold: () => boolean) => void;
  /** Opens a file that is closed. */
  readonly openFile: (index: number) => void;
}

/** Opens the unchanged code that the diff hides, and keeps the code around it in place. */
export interface HiddenCode {
  readonly openRows: (block: Block, row: Row, from: From) => void;
  readonly openGap: (index: number, gap: number, from: From, size?: number) => void;
  /** Shows all code of a file, or hides the unchanged code again. */
  readonly turnWhole: (index: number) => void;
  readonly drawGaps: (index: number) => void;
  /** Long lines can push a gap away once they are drawn, so the focus goes after it. */
  readonly followFocus: () => void;
  readonly isFollowing: () => boolean;
  readonly stopFollowing: () => void;
}

/** Whether opening lines keeps the code below the gap in place, and not the code above it. */
const opensUpward = (from: From, isFirst: boolean) =>
  isFirst ? from !== 'above' : from === 'below';

const buttonOf = (gap: HTMLElement | undefined, from: From) =>
  gap?.querySelector<HTMLElement>(`button[value='${from}']`) ??
  gap?.querySelector<HTMLElement>('button') ??
  undefined;

const isPointing = () => 'pointing' in document.documentElement.dataset;

const focusRow = (target: HTMLElement) => {
  target.focus({ preventScroll: true });

  if (!isPointing()) {
    target.scrollIntoView({ block: 'nearest' });
  }
};

export const hiddenCode = ({
  node,
  laid,
  mounted,
  gaps,
  documents,
  expansions,
  shown,
  spot,
  scroller: { scrollPosition, seek },
  isDrawn,
  draw,
  drawGap,
  refreshHeader,
  showFiles,
  refresh,
  openFile,
}: Context): HiddenCode => {
  /** The gap that keeps the focus, until all code around it is drawn. */
  let followed: { readonly id: Key; readonly from: From } | undefined;

  /** Remembers what is on screen, to hold it once other lines are open. */
  const holdView = () => {
    const seen = { top: scrollPosition(), height: node.clientHeight };
    const find = keptView(laid.plan.blocks, seen, (index) => documents.loaded.get(index)?.rows);

    return () => {
      const kept = find(laid.plan.blocks);

      return kept !== undefined && spot.pin(blockKey(kept.block), kept.distance);
    };
  };

  /** Holds the code beside a gap while some of its lines open. */
  const holdBeside = (gap: Block, isUpward: boolean, opened: () => Key | undefined) => {
    const scroll = scrollPosition();
    const { blocks } = laid.plan;
    const next = blocks[blocks.findIndex(({ top }) => top === gap.top) + 1];

    return () => {
      const id = isUpward ? next && blockKey(next) : opened();
      const top = isUpward ? next?.top : gap.top;

      return id !== undefined && top !== undefined && spot.pin(id, top - scroll);
    };
  };

  /** Moves the focus to what is left of a gap, and goes there with a reader without a pointer. */
  const focusGap = (id: Key, from: From) => {
    const block = laid.plan.blocks.find((other) => blockKey(other) === id);
    const above = block ? block.top - scrollPosition() : 0;
    const isSeen = above >= 0 && above + (block?.height ?? 0) <= node.clientHeight;

    if (!isSeen && !isPointing() && spot.pin(id, node.clientHeight / 2)) {
      draw();
    }

    buttonOf(mounted.get(id)?.element, from)?.focus({ preventScroll: true });
  };

  const keepFocus = (id: Key, from: From) => {
    focusGap(id, from);
    followed = { id, from };
  };

  const openRows = (block: Block, row: Row, from: From) => {
    const { index } = block;
    const view = documents.loaded.get(index);

    if (!view || !row.gap) {
      return;
    }

    const { first, last } = rowsToOpen(view, row.gap, from);
    const isUpward = opensUpward(from, row.gap.first === 0);
    const hold = holdBeside(block, isUpward, () => view.rows[first]);
    const hadFocus = mounted.get(row)?.element.contains(document.activeElement) === true;

    spot.stopSettling();
    reveal(view, first, last);
    expansions.set(index, view.expanded);
    refresh(index, hold);

    if (hadFocus) {
      const remaining = view.visible.find(
        ({ gap }) => gap?.last === first - 1 || gap?.first === last + 1,
      );

      const revealed = view.rows[isUpward ? last : first];
      const opened = revealed && mounted.get(revealed)?.element;

      if (remaining) {
        keepFocus(remaining, from);
      } else if (opened) {
        opened.tabIndex = -1;
        focusRow(opened);
      }
    }
  };

  const drawGaps = (index: number) => {
    for (const item of mounted.values()) {
      if (item.block.index === index && isGap(item.block)) {
        drawGap(item);
      }
    }
  };

  const redrawGaps = (index: number, hold: () => boolean) => {
    showFiles();

    if (!hold()) {
      seek(laid.startOf(index));
    }

    draw();
    drawGaps(index);
    refreshHeader(index);
  };

  const openGap = (index: number, gap: number, from: From, size?: number) => {
    const block = laid.plan.blocks.find(
      (other) => other.index === index && other.gap === gap && isGap(other),
    );

    if (!block) {
      return;
    }

    spot.checkChosen();
    spot.stopSettling();

    const { above, below } = gaps.partsOf(index, gap);
    const opened = () => gaps.partsOf(index, gap).above[above.length]?.page;
    const isUpward = opensUpward(from, gap === 0);
    const beside = holdBeside(block, isUpward, opened);
    const distance = block.top - scrollPosition();

    const hold = () => {
      const pinned = size !== undefined && spot.pin(blockKey(block), distance);

      return pinned || beside();
    };

    const hadFocus = mounted.get(blockKey(block))?.element.contains(document.activeElement);

    gaps.open(index, gap, from, size);
    redrawGaps(index, hold);

    if (hadFocus !== true) {
      return;
    }

    const parts = gaps.partsOf(index, gap);

    if (parts.hidden) {
      const button = size === undefined ? from : 'all';

      keepFocus(blockKey(block), button);

      return;
    }

    // The last new page is just before any pages already opened from below.
    const last = from === 'below' ? parts.below.at(-1 - below.length) : parts.above.at(-1);
    const page = isUpward ? last?.page : opened();
    const code = page === undefined ? undefined : mounted.get(page)?.element;

    if (code) {
      code.tabIndex = -1;
      code.focus({ preventScroll: true });
    }
  };

  const turnWhole = (index: number) => {
    const now = shown.of(index);
    const view = documents.rendered.has(index) ? documents.loaded.get(index) : undefined;

    if (!now) {
      return;
    }

    spot.checkChosen();
    spot.stopSettling();

    const isOpening = now === 'part';

    openFile(index);

    const hold = holdView();

    if (view) {
      view.expanded.clear();
      const last = isOpening ? view.rows.length - 1 : -1;

      reveal(view, 0, last);
      expansions.set(index, view.expanded);
      refresh(index, hold);
    } else {
      const turn = isOpening ? gaps.openAll : gaps.closeAll;

      turn(index);
      redrawGaps(index, hold);
    }
  };

  const followFocus = () => {
    const isStill = spot.pinned?.scroll === scrollPosition();
    const isWaiting = isStill && !isDrawn();

    if (!followed || isWaiting) {
      return;
    }

    const { id, from } = followed;
    const active = document.activeElement;
    const isLost = active === node || active === document.body;
    const isFree = isLost || mounted.get(id)?.element.contains(active) === true;

    followed = undefined;

    if (isStill && isFree) {
      focusGap(id, from);
    }
  };

  return {
    openRows,
    openGap,
    turnWhole,
    drawGaps,
    followFocus,
    isFollowing: () => followed !== undefined,
    stopFollowing(): void {
      followed = undefined;
    },
  };
};
