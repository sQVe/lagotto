import { rowHeights } from '../../../kit/style/rowHeights.ts';
import type { KeptPlace } from '../kept/kept.ts';
import type { LaidOut } from '../layout/laidOut.ts';
import type { Place } from '../layout/place.ts';
import { blockKey, isGap, locate } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import { drawnIn } from '../mounted.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { Chosen } from '../partMarks/currentStop.ts';
import type { Row } from '../prose/markdown.ts';
import { lineBelow } from './heldLine.ts';
import type { HeldLine } from './heldLine.ts';
import type { Scroller } from './scroller.ts';

type Key = ReturnType<typeof blockKey>;

/** A line that stays where it is, until the reader scrolls. */
export interface Held extends HeldLine {
  readonly index: number;
  scroll: number;
}

/** What is at the top of the screen, and how far it is scrolled past. */
export interface TopPlace {
  readonly anchor: Block | undefined;
  readonly delta: number;
  readonly order: readonly number[];
}

/** A place whose file left the diff. In a newer version of the review, only `kept` tells it. */
export interface LostPlace extends TopPlace {
  kept?: KeptPlace | undefined;
}

/** What files took along when they left the diff, while the reader stays where that led. */
interface Lost {
  /** What was at the top, unless it is still there. */
  readonly place: LostPlace | undefined;
  /** The file that the reader had picked. */
  readonly picked: number | undefined;
  /** Whether the file of the place is back in the diff, but only its text finds the place. */
  readonly isNear: boolean;
  scroll: number;
}

interface Context {
  readonly node: HTMLElement;
  readonly laid: Pick<LaidOut, 'plan' | 'startOf'>;
  readonly mounted: MountedBlocks;
  readonly scroller: Pick<
    Scroller,
    'movedFrom' | 'physicalScrollTop' | 'read' | 'scrollPosition' | 'seek' | 'viewHeight'
  >;
  readonly rowHeight: () => number;
  /** Where to scroll for a file, or for what was chosen in it. */
  readonly topFor: (index: number) => number;
}

/** What to keep in place while the review around it changes, until the reader scrolls. */
export interface ReadingSpot {
  /** The file at the top of the screen, or -1 when there is none. */
  current: number;
  /**
   * The file that the reader has scrolled to, or -1. It is the one at the top, except near the end,
   * where files cannot reach the top.
   */
  reached: number;
  /** How far below the top of the screen the header of that file was then. */
  reachedDepth: number;
  /** Whether how far the reader scrolled there says which file they reached, not what they see. */
  isInLastScreen: boolean;
  /** Whether the last scroll there got to another file. */
  isAtNewFile: boolean;
  /** The file that is marked in the list and that keys act on: the chosen one, or the one reached. */
  readonly active: () => number;
  held: Held | undefined;
  /** A block that stays at its place on screen until the reader scrolls. */
  pinned:
    | {
        key: Key;
        scroll: number;
        /** Whether it stays only until the screen is drawn. What is at the top then stays instead. */
        readonly isBrief: boolean;
      }
    | undefined;
  /** The row of a document that a switch between views put back in place. */
  returned: Row | undefined;
  /**
   * A file near the end cannot reach the top, so the picked file stays the active one until the
   * reader scrolls away.
   */
  chosen: Chosen | undefined;
  lost: Lost | undefined;
  /** Where the reader was in files that were alone in the diff, while a filter shows another alone. */
  readonly alone: Map<number, LostPlace>;
  /** Lets go of what was chosen once the reader has scrolled away from it. */
  readonly checkChosen: () => void;
  /** Keeps what was chosen or lost when the place changes by itself. */
  readonly moveAlong: () => void;
  /** Forgets the chosen file and the one reached, because the reader goes to an end or on from it. */
  readonly letGo: () => void;
  /** Makes the file that the reader has scrolled to the chosen one, unless there is one already. */
  readonly keepCurrent: () => void;
  /** Once the reader works inside a file, content that loads later must not move it. */
  readonly stopSettling: () => void;
  /** The marked change need not stay on screen any longer, so the current one goes near the top. */
  readonly leaveMarked: () => void;
  /** Folding or redrawing can move a change or match. Resume navigation from the visible lines. */
  readonly forgetChange: (index: number) => void;
  /** Whether some of the header of a file is on screen, apart from the one at the top. */
  readonly isBelow: (index: number) => boolean;
  /** The held line, unless the reader has scrolled since. */
  readonly checkHeld: () => Held | undefined;
  readonly lineAtTop: () => Held | undefined;
  /** The first line on screen of a drawn page. */
  readonly firstLineOf: (block: Block) => Held | undefined;
  readonly anchorAtTop: () => Block | undefined;
  readonly holdLine: (line: Held | undefined) => void;
  /**
   * Holds the content still after a new layout, or moves a picked file as near the top as it can
   * be. Says whether there was something to hold.
   */
  readonly holdPosition: (anchor: Block | undefined, delta: number) => boolean;
  /** Does the same, or else goes to the start of the file. */
  readonly returnTo: (anchor: Block | undefined, delta: number) => void;
  /**
   * Puts a block at a distance below the top of the screen, and keeps it there. Its file stays at
   * the top. For a row that a switch puts back, tells whether its file may start further down.
   */
  readonly pin: (id: Key, distance: number, back?: { readonly startsBelow: boolean }) => boolean;
  /** Scrolls to a line and holds it, if its page is there. */
  readonly seekLine: (line: Held, place?: Place, start?: number) => boolean;
}

const subpixel = 0.5;

export const readingSpot = ({
  node,
  laid,
  mounted,
  scroller: { movedFrom, physicalScrollTop, read, scrollPosition, seek, viewHeight },
  rowHeight,
  topFor,
}: Context): ReadingSpot => {
  const checkHeld = () => (spot.held?.scroll === scrollPosition() ? spot.held : undefined);

  const firstLineOf = (block: Block): Held | undefined => {
    const drawn = drawnIn(mounted, block.page);
    const line = drawn && lineBelow(drawn, block.page, node.getBoundingClientRect().top);

    return line && { ...line, index: block.index, scroll: scrollPosition() };
  };

  // A new height of the review can have moved the page since its place was read.
  const isAt = (top: number) =>
    read(physicalScrollTop()) === scrollPosition() && Math.abs(top - scrollPosition()) < subpixel;

  const keepPosition = (block: Block, delta: number, startsBelow = false) => {
    const { pinned } = spot;
    const isPinned = pinned?.key === blockKey(block);
    // A pinned block can be in a file further down, whose start is on screen.
    const isBelowTop = isPinned && block.index !== spot.current;
    const isFree = block.page < 0 || isBelowTop || startsBelow;
    const start = isFree ? 0 : laid.startOf(block.index);
    const line = checkHeld();
    const top = Math.max(start, block.top + delta);

    // Avoid writing scrollTop when the anchor did not move; writing it cancels compositor smooth scroll.
    if (!isAt(top)) {
      seek(top);
    }

    if (pinned && isPinned) {
      pinned.scroll = scrollPosition();
    }

    if (line) {
      line.scroll = scrollPosition();
    }
  };

  const holdPosition = (anchor: Block | undefined, delta: number): boolean => {
    if (spot.chosen?.settling === true) {
      seek(topFor(spot.chosen.index));

      return true;
    }

    const retained =
      anchor && laid.plan.blocks.find((block) => blockKey(block) === blockKey(anchor));

    if (retained) {
      keepPosition(retained, delta);
    }

    return retained !== undefined;
  };

  const spot: ReadingSpot = {
    current: -1,
    reached: -1,
    reachedDepth: 0,
    isInLastScreen: false,
    isAtNewFile: false,
    active: () => spot.chosen?.index ?? spot.reached,
    held: undefined,
    pinned: undefined,
    returned: undefined,
    chosen: undefined,
    lost: undefined,
    alone: new Map(),
    checkChosen(): void {
      const { chosen } = spot;

      if (!chosen || node.scrollTop === chosen.scroll) {
        return;
      }

      // A taller window pulls the end of the review down without the reader scrolling.
      const resized = node.clientHeight !== chosen.viewport;
      const atEnd = node.scrollTop >= node.scrollHeight - node.clientHeight - 1;

      if (!resized || !atEnd) {
        spot.chosen = undefined;
      }
    },
    moveAlong(): void {
      const scroll = physicalScrollTop();

      if (spot.chosen) {
        spot.chosen.scroll = scroll;
        spot.chosen.viewport = viewHeight();
      }

      if (spot.lost?.scroll === movedFrom()) {
        spot.lost.scroll = scroll;
      }
    },
    letGo(): void {
      spot.lost = undefined;
      spot.chosen = undefined;
      spot.reached = -1;
    },
    keepCurrent(): void {
      spot.checkChosen();

      spot.chosen ??= {
        index: spot.reached,
        settling: false,
        scroll: node.scrollTop,
        viewport: node.clientHeight,
      };
    },
    stopSettling(): void {
      const { chosen } = spot;

      if (!chosen) {
        return;
      }

      chosen.settling = false;
      delete chosen.marked;

      // A change that is not known yet would be marked without going there.
      if (typeof chosen.change === 'string') {
        delete chosen.change;
      }
    },
    leaveMarked(): void {
      const { chosen } = spot;

      if (chosen?.marked !== undefined) {
        delete chosen.marked;
        chosen.settling = true;
      }
    },
    forgetChange(index): void {
      const { chosen } = spot;

      if (chosen?.index === index) {
        delete chosen.change;
        delete chosen.match;
      }
    },
    isBelow(index): boolean {
      const bottom = laid.startOf(index) - scrollPosition();

      return bottom >= 0 && bottom - rowHeights.fileHeader < node.clientHeight;
    },
    checkHeld,
    lineAtTop(): Held | undefined {
      const { blocks } = laid.plan;
      const block = blocks[locate(blocks, scrollPosition())];

      // A row of hidden lines names the page beside it, which can be further down.
      return !block || isGap(block) ? undefined : firstLineOf(block);
    },
    firstLineOf,
    anchorAtTop(): Block | undefined {
      const { blocks } = laid.plan;
      const { pinned } = spot;

      if (pinned?.scroll === scrollPosition()) {
        const match = blocks.find((block) => blockKey(block) === pinned.key);

        if (match) {
          return match;
        }
      }

      spot.pinned = undefined;
      const first = locate(blocks, scrollPosition());
      const top = blocks[first];

      if (!top?.row?.gap) {
        return top;
      }

      return blocks[first + 1] ?? blocks[first - 1];
    },
    holdLine(line): void {
      // A shorter review can end above the place of the line.
      if (line && spot.chosen?.settling !== true) {
        line.scroll = scrollPosition();
        spot.held = line;
      }
    },
    holdPosition,
    returnTo(anchor, delta): void {
      // A page that could not load has no line to find, and the other layout can lack the page.
      if (!holdPosition(anchor, delta) && anchor) {
        seek(laid.startOf(anchor.index));
      }
    },
    pin(id, distance, back): boolean {
      const block = laid.plan.blocks.find((other) => blockKey(other) === id);

      if (block) {
        spot.held = undefined;
        spot.pinned = { key: id, scroll: 0, isBrief: back !== undefined };
        spot.returned = back ? block.row : spot.returned;
        keepPosition(block, -distance, back?.startsBelow);
      }

      return block !== undefined;
    },
    seekLine(line, place = line.place, start = line.top): boolean {
      const target = laid.plan.blocks.find(
        ({ page, rows }) => rows !== undefined && page === place.page,
      );

      if (!target) {
        return false;
      }

      seek(target.top + place.line * rowHeight() - start);
      spot.held = { ...line, place, scroll: scrollPosition() };

      return true;
    },
  };

  return spot;
};
