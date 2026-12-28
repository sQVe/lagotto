import type { Gaps } from '../gaps/gaps.ts';
import { pagesIn } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block, Documents, FileEntry } from '../layout/reviewLayout.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PageCache } from '../pages/pageCache.ts';
import { reveal, textOf } from '../prose/prose.ts';
import type { DocumentView } from '../prose/prose.ts';
import type { HeldLine } from '../scroll/heldLine.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { findAgain, readLines } from '../scroll/sameLine.ts';
import type { ReadPage } from '../scroll/sameLine.ts';
import type { KeptPlace, KeptReview } from './kept.ts';
import { findRow } from './sameRow.ts';
import { drawnLimit, readyLimit, waitWhile } from './waitWhile.ts';

interface Context {
  readonly older: KeptReview;
  readonly initial: { readonly holdsCurrent?: boolean; readonly leftFor?: readonly number[] };
  readonly signal: AbortSignal;
  readonly files: readonly FileEntry[];
  readonly gaps: Pick<Gaps, 'awaitsEnd' | 'openedAt'>;
  readonly cache: Pick<PageCache, 'load'>;
  readonly documents: Pick<Documents, 'loaded' | 'rendered'>;
  /** The rows of each document that the reader opened, by their place. */
  readonly expansions: Map<number, Set<number>>;
  readonly collapsed: ReadonlySet<number>;
  readonly mounted: MountedBlocks;
  readonly blocks: () => readonly Block[];
  readonly starts: () => ReadonlyMap<number, number>;
  readonly layout: () => Layout;
  readonly node: Pick<HTMLElement, 'scrollTop'>;
  readonly spot: Pick<ReadingSpot, 'alone' | 'chosen' | 'isBelow' | 'lost' | 'seekLine'>;
  readonly scrollPosition: () => number;
  readonly seek: (top: number) => void;
  readonly draw: () => void;
  readonly settleLine: () => void;
  readonly isOnScreen: (element: Element) => boolean;
  /** Whether the code on screen is drawn at its real height. */
  readonly isDrawn: () => boolean;
  /** Shows the hidden lines whose number became known. */
  readonly showLearned: () => void;
  /** Keeps a row at a distance below the top of the screen, if it is there. */
  readonly pin: ReadingSpot['pin'];
}

/** Goes back to where the reader was, also in an older version of the review. */
export interface ReturnToPlace {
  /** Opens the hidden rows that were open in the older version of the review. */
  readonly openRows: (index: number, view: DocumentView) => void;
  /** Puts the first row back that a loaded document still has. */
  readonly holdRow: (index: number) => boolean;
  /** Calls back once it is there, unless the review was shown without waiting for it. */
  readonly start: (done: () => void) => void;
  /**
   * Finds the place again whose file a filter had left out, unless the reader goes elsewhere on the
   * way. Then picks the file that they had picked there. Takes where they were before other files
   * were listed, for the next time.
   */
  readonly goBack: (before: KeptPlace | undefined, pick: (index: number) => void) => void;
  /** Whether it is on the way to where the reader was in the older version. */
  readonly isReturning: () => boolean;
  /** Waits until the code at the kept place is drawn, unless that takes too long. */
  readonly ready: () => Promise<void>;
  /** Waits a moment for the first code to be drawn, and lets what is slower go on. */
  readonly drawn: () => Promise<void>;
}

/** How many pages to look through for a line at once, the closest to its earlier place first. */
const pagesAtOnce = 40;

export const returnToPlace = ({
  older,
  initial: { holdsCurrent: isSameCode = false, leftFor = [] },
  signal,
  files,
  gaps,
  cache,
  documents,
  expansions,
  collapsed,
  mounted,
  blocks,
  starts,
  layout,
  node,
  spot,
  scrollPosition,
  seek,
  draw,
  settleLine,
  isOnScreen,
  isDrawn,
  showLearned,
  pin,
}: Context): ReturnToPlace => {
  const closedRows = new Map(older.openedRows);
  /** The rows of a document to find again once it has loaded. */
  let lostRows: KeptPlace | undefined;
  let hasFoundRow = false;
  /** Where the reader is brought back to, as long as they do not go elsewhere. */
  let trip: { readonly place: KeptPlace; readonly isWanted: () => boolean } | undefined;

  const isGoingTo = (place: KeptPlace) => trip?.place === place && trip.isWanted();
  const startOf = (index: number) => starts().get(index) ?? 0;

  const isAllListed = (order: readonly number[]) => order.every((index) => starts().has(index));

  const goTo = (top: number) => {
    seek(top);
    draw();
  };

  /** Puts the top of a line at a distance below the top of the screen, and holds it there. */
  const goToLine = (line: HeldLine & { readonly index: number }, start: number) => {
    spot.seekLine({ ...line, scroll: 0 }, line.place, start);
    draw();
    settleLine();
  };

  const openRows = (index: number, view: DocumentView) => {
    const texts = closedRows.get(index);

    if (texts && closedRows.delete(index)) {
      for (const [place, row] of view.rows.entries()) {
        if (!row.changed && texts.has(textOf(row))) {
          reveal(view, place, place);
        }
      }

      expansions.set(index, view.expanded);
    }
  };

  const holdRow = (index: number): boolean => {
    const place = lostRows;

    if (place?.index !== index || !isGoingTo(place)) {
      return false;
    }

    lostRows = undefined;
    const rows = documents.loaded.get(index)?.visible ?? [];

    const found = findRow(place.rows, rows);

    hasFoundRow = found !== undefined && pin(found.row, found.top, { startsBelow: place.past < 0 });

    return hasFoundRow;
  };

  /** Keeps a document in view, because it loads only there and code above it can still grow. */
  const keepOnScreen = (index: number) => {
    const block = blocks().find((own) => own.index === index && own.loading === true);

    if (block) {
      pin(blockKey(block), block.top - scrollPosition());
    }
  };

  /** The hidden lines of a file that are open, which have pages of their own. */
  const openedPages = (index: number): readonly ReadPage[] =>
    blocks().flatMap(({ index: own, page }) => {
      const opened = own === index ? gaps.openedAt(page) : undefined;

      const left = Array.from({ length: opened?.lines ?? 0 }, (_, line) => ({
        number: (opened?.old ?? 0) + line,
        text: '',
        isChanged: false,
      }));

      return opened ? [{ page, lines: { left, right: [] } }] : [];
    });

  const findKept = async (place: KeptPlace, isSure: boolean) => {
    const { index, page, lines } = place;
    const file = files[index];

    if (!file || lines.length === 0 || collapsed.has(index)) {
      return undefined;
    }

    const { first, pages } = pagesIn(file, layout());
    const earlier = Math.min(page, pages.length - 1);

    const closest = Array.from(pages.keys()).toSorted(
      (a, b) => Math.abs(a - earlier) - Math.abs(b - earlier),
    );

    // The reader can have left another view of the review than the one that opens.
    const isOtherView = older.takesClosest === true && !older.sameBase.has(index);

    const readPlace = async (own: number) => {
      const number = first + own;

      return { page: number, lines: readLines(await cache.load(number, signal)) };
    };

    const findFrom = async (start: number): Promise<ReturnType<typeof findAgain>> => {
      const near = closest.slice(start, start + pagesAtOnce).toSorted((a, b) => a - b);
      const loaded = await Promise.all(near.map(readPlace));
      const all = [...loaded, ...openedPages(index)];
      const next = start + pagesAtOnce;
      const isLast = next >= closest.length || !isGoingTo(place);

      return (
        findAgain(lines, all, older.sameBase.has(index), {
          isSure,
          isSameCode: isSameCode || isOtherView,
        }) ?? (isLast ? undefined : await findFrom(next))
      );
    };

    return findFrom(0);
  };

  /** Finds the line whose number is the closest to where the reader was, when that code is gone. */
  const findNearest = async ({ index, page, lines }: KeptPlace) => {
    const file = files[index];
    const [line] = lines;

    if (!file || !line || collapsed.has(index)) {
      return undefined;
    }

    // Another old version numbers its lines in another way.
    const isMoved = line.side === 'left' && !older.sameBase.has(index);
    const isNew = isMoved && line.newNumber !== undefined;
    const side = isNew ? 'right' : line.side;
    const wanted = isNew ? line.newNumber : line.number;
    const { first, pages } = pagesIn(file, layout());
    const from = Math.max(0, Math.min(page, pages.length - 1) - pagesAtOnce / 2);
    const own = Array.from(pages.keys()).slice(from, from + pagesAtOnce);

    const loaded = await Promise.all(
      own.map(async (number) => readLines(await cache.load(first + number, signal))[side]),
    );

    const [nearest] = loaded
      .flatMap((all, at) =>
        all.map(({ number }, place) => ({
          page: first + (own[at] ?? 0),
          place,
          distance: Math.abs(number - wanted),
        })),
      )
      .toSorted((a, b) => a.distance - b.distance);

    return nearest && { ...nearest, line: { ...line, side, offset: 0 } };
  };

  const isLoading = () => {
    const items = Array.from(mounted.values());

    return items.some(({ element, loading }) => loading === true && isOnScreen(element));
  };

  /**
   * Goes to the first line of the top file that is still there, or else the closest one, but not above
   * that file when it was at the top.
   */
  const returnToLine = async (place: KeptPlace, isSure: boolean) => {
    const same = await findKept(place, isSure);
    // The start of the next file tells more than a line that is only close.
    const goesNear = older.takesClosest === true && !isSure;
    const found = same ?? (goesNear ? await findNearest(place) : undefined);

    // The review can have been shown without waiting any longer, and nothing moves after that.
    if (!found || !isGoingTo(place) || signal.aborted) {
      return false;
    }

    const { side, offset, top, start } = found.line;
    const now = { page: found.page, side, line: found.place };

    goToLine({ place: now, offset, top, index: place.index }, start);

    const wasInside = place.past >= 0;

    if (wasInside && scrollPosition() < startOf(place.index)) {
      goTo(startOf(place.index));
    }

    return true;
  };

  /** Puts the start of a file back where it was. The files above can still get another height. */
  const returnToStart = async (place: KeptPlace, { index, top }: KeptPlace['below'][number]) => {
    const hold = () => {
      goTo(startOf(index) - top);
    };

    hold();
    await waitWhile(() => isGoingTo(place) && isLoading(), signal);

    if (isGoingTo(place) && !signal.aborted) {
      hold();
    }
  };

  const returnInside = async (place: KeptPlace) => {
    // Hidden lines at the end of the file open only once their number is known.
    if (older.opened.has(place.index)) {
      await waitWhile(() => isGoingTo(place) && gaps.awaitsEnd(place.index), signal);
      showLearned();
    }

    const next = place.below.find(({ index }) => starts().has(index));

    const isAtLine = await returnToLine(place, next !== undefined);

    if (isAtLine || !isGoingTo(place) || signal.aborted) {
      return;
    }

    if (next) {
      await returnToStart(place, next);
    } else if (place.lines.length > 0) {
      goTo(startOf(place.index));
    }
  };

  /**
   * Goes back to what is still there of what was on screen, or else to the start of the file. Until
   * its pages are read, the reader is at this distance from that start.
   */
  const returnTo = async (place: KeptPlace, distance: number) => {
    const { index, isInside, rows } = place;

    if (!starts().has(index)) {
      return;
    }

    const isDocument = rows.length > 0 && documents.rendered.has(index) && !collapsed.has(index);

    lostRows = isDocument ? place : undefined;
    goTo(startOf(index) + distance);

    // Only a document that still has to load finds its row by itself.
    if (documents.loaded.has(index)) {
      holdRow(index);
      draw();
    } else if (isDocument) {
      keepOnScreen(index);
    }

    await waitWhile(() => isGoingTo(place) && lostRows !== undefined, signal);

    // Another trip can have started, which finds a row of its own.
    if (isInside && isGoingTo(place) && !hasFoundRow) {
      await returnInside(place);
    }
  };

  const travel = (next: NonNullable<typeof trip>, distance: number, done: () => void) => {
    const finish = () => {
      // The reader can have gone elsewhere, or seen the review without waiting for this.
      const isInTime = isGoingTo(next.place);

      if (trip === next) {
        trip = undefined;
      }

      if (isInTime) {
        done();
      }
    };

    trip = next;
    hasFoundRow = false;
    returnTo(next.place, distance).then(finish).catch(finish);
  };

  const start = (done: () => void) => {
    const { place, lost, alone = [] } = older;

    // Another version can lack every file that the filter leaves out.
    if (lost && !isAllListed(lost.order)) {
      const { picked, order } = lost;
      const own = lost.place && { anchor: undefined, delta: 0, order, kept: lost.place };

      spot.lost = { place: own, picked, isNear: false, scroll: node.scrollTop };
    }

    for (const { place: kept, order } of alone) {
      if (kept && leftFor.includes(kept.index)) {
        spot.alone.set(kept.index, { anchor: undefined, delta: 0, order, kept });
      }
    }

    if (place) {
      const { lines, rows, past } = place;
      // Without its pages, the reader starts at the top of the file.
      const distance = lines.length + rows.length > 0 ? 0 : past;

      travel({ place, isWanted: () => true }, distance, done);
    }
  };

  const goBack = (before: KeptPlace | undefined, pick: (index: number) => void) => {
    const { lost, chosen } = spot;

    if (!lost?.place) {
      return;
    }

    lost.place.kept ??= before;

    const { kept: place, order } = lost.place;

    if (!place || !lost.isNear) {
      return;
    }

    const end = performance.now() + readyLimit;

    const isWanted = () => {
      const isHere = spot.lost === lost && lost.scroll === node.scrollTop;

      return isHere && spot.chosen === chosen && performance.now() < end;
    };

    // The place is on screen from the start, and most often it did not move.
    const distance = place.rows.length > 0 ? 0 : place.past;

    travel({ place, isWanted }, distance, () => {
      // Files that are still left out can keep it from getting to the top.
      if (isAllListed(order)) {
        spot.lost = undefined;
      }

      if (lost.picked !== undefined && !chosen && spot.isBelow(lost.picked)) {
        pick(lost.picked);
      }
    });
  };

  const isReady = () => {
    const isPlaced = !trip && lostRows === undefined;

    return isPlaced && !isLoading() && isDrawn();
  };

  const ready = async () => {
    const end = performance.now() + readyLimit;

    await waitWhile(() => performance.now() < end && !isReady(), signal);

    trip = undefined;
    lostRows = undefined;
  };

  const drawn = () => {
    const end = performance.now() + drawnLimit;

    return waitWhile(() => performance.now() < end && !isReady(), signal);
  };

  const isReturning = () => trip !== undefined && trip.place === older.place;

  return { openRows, holdRow, start, goBack, isReturning, ready, drawn };
};
