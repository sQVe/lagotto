import type { Gaps } from '../gaps/gaps.ts';
import { pagesIn } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import type { Block, Documents, FileEntry } from '../layout/reviewLayout.ts';
import type { MountedBlocks } from '../mounted.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { Row } from '../prose/markdown.ts';
import { reveal, textOf } from '../prose/prose.ts';
import type { DocumentView } from '../prose/prose.ts';
import type { HeldLine } from '../scroll/heldLine.ts';
import { findAgain, readLines } from '../scroll/sameLine.ts';
import type { ReadPage } from '../scroll/sameLine.ts';
import type { KeptPlace, KeptReview } from './kept.ts';
import { readyLimit, waitWhile } from './waitWhile.ts';

interface Context {
  readonly older: KeptReview;
  readonly initial: { readonly holdsCurrent?: boolean };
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
  readonly scrollPosition: () => number;
  readonly isOnScreen: (element: Element) => boolean;
  /** Whether the code on screen is drawn at its real height. */
  readonly isDrawn: () => boolean;
  /** Scrolls there and draws it. */
  readonly goTo: (top: number) => void;
  /** Puts the top of a line at a distance below the top of the screen, and holds it there. */
  readonly goToLine: (line: HeldLine & { readonly index: number }, start: number) => void;
  /** Shows the hidden lines whose number became known. */
  readonly showLearned: () => void;
  /** Keeps a row at a distance below the top of the screen, if it is there. */
  readonly pin: (row: Row, distance: number) => boolean;
}

/** Goes back to where the reader was in the older version of the review. */
export interface ReturnToPlace {
  /** Opens the hidden rows that were open in the older version of the review. */
  readonly openRows: (index: number, view: DocumentView) => void;
  /** Puts the first row back that a loaded document still has. */
  readonly holdRow: (index: number) => boolean;
  /** Calls back once it is there, unless the review was shown without waiting for it. */
  readonly start: (done: () => void) => void;
  readonly isReturning: () => boolean;
  /** Waits until the code at the kept place is drawn, unless that takes too long. */
  readonly ready: () => Promise<void>;
}

/** How many pages to look through for a line at once, the closest to its earlier place first. */
const pagesAtOnce = 40;

export const returnToPlace = ({
  older,
  initial: { holdsCurrent: isSameCode = false },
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
  scrollPosition,
  isOnScreen,
  isDrawn,
  goTo,
  goToLine,
  showLearned,
  pin,
}: Context): ReturnToPlace => {
  const closedRows = new Map(older.openedRows);
  /** The rows of a document to find again once it has loaded. */
  let lostRows: KeptPlace | undefined;
  let hasFoundRow = false;
  let isReturning = false;

  const startOf = (index: number) => starts().get(index) ?? 0;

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

    if (place?.index !== index) {
      return false;
    }

    lostRows = undefined;
    const rows = documents.loaded.get(index)?.visible ?? [];

    hasFoundRow = place.rows.some(({ text, top }) => {
      const row = rows.find((other) => !other.gap && textOf(other) === text);

      return row !== undefined && pin(row, top);
    });

    return hasFoundRow;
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

  const findKept = async ({ index, page, lines }: KeptPlace, isSure: boolean) => {
    const file = files[index];

    if (!file || lines.length === 0 || collapsed.has(index)) {
      return undefined;
    }

    const { first, pages } = pagesIn(file, layout());
    const earlier = Math.min(page, pages.length - 1);

    const closest = Array.from(pages.keys()).toSorted(
      (a, b) => Math.abs(a - earlier) - Math.abs(b - earlier),
    );

    const readPlace = async (place: number) => {
      const number = first + place;

      return { page: number, lines: readLines(await cache.load(number, signal)) };
    };

    const findFrom = async (start: number): Promise<ReturnType<typeof findAgain>> => {
      const near = closest.slice(start, start + pagesAtOnce).toSorted((a, b) => a - b);
      const loaded = await Promise.all(near.map(readPlace));
      const all = [...loaded, ...openedPages(index)];
      const next = start + pagesAtOnce;
      const isLast = next >= closest.length || !isReturning;

      return (
        findAgain(lines, all, older.sameBase.has(index), { isSure, isSameCode }) ??
        (isLast ? undefined : await findFrom(next))
      );
    };

    return findFrom(0);
  };

  const isLoading = () => {
    const items = Array.from(mounted.values());

    return items.some(({ element, loading }) => loading === true && isOnScreen(element));
  };

  /** Goes to the first line of the top file that is still there, but not above that file when it was at the top. */
  const returnToLine = async (place: KeptPlace, isSure: boolean) => {
    const found = await findKept(place, isSure);

    // The review can have been shown without waiting any longer, and nothing moves after that.
    if (!found || !isReturning || signal.aborted) {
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
  const returnToStart = async ({ index, top }: KeptPlace['below'][number]) => {
    const hold = () => {
      goTo(startOf(index) - top);
    };

    hold();
    await waitWhile(() => isReturning && isLoading(), signal);

    if (isReturning && !signal.aborted) {
      hold();
    }
  };

  const returnInside = async (place: KeptPlace) => {
    // Hidden lines at the end of the file open only once their number is known.
    if (older.opened.has(place.index)) {
      await waitWhile(() => isReturning && gaps.awaitsEnd(place.index), signal);
      showLearned();
    }

    const next = place.below.find(({ index }) => starts().has(index));

    if (await returnToLine(place, next !== undefined)) {
      return;
    }

    if (next) {
      await returnToStart(next);
    }
  };

  /** Goes back to what is still there of what was on screen, or else to the start of the file. */
  const returnTo = async (place: KeptPlace) => {
    const { index, isInside, past, lines, rows } = place;

    if (!starts().has(index)) {
      return;
    }

    const isDocument = rows.length > 0 && documents.rendered.has(index) && !collapsed.has(index);
    const distance = lines.length + rows.length > 0 ? 0 : past;

    lostRows = isDocument ? place : undefined;
    goTo(startOf(index) + distance);
    await waitWhile(() => isReturning && lostRows !== undefined, signal);

    if (isInside && !hasFoundRow) {
      await returnInside(place);
    }
  };

  const start = (done: () => void) => {
    if (!older.place) {
      return;
    }

    const finish = () => {
      // The review can have been shown without waiting for this.
      const isInTime = isReturning;

      isReturning = false;

      if (isInTime) {
        done();
      }
    };

    isReturning = true;
    // Without its pages, the reader starts at the top of the file.
    returnTo(older.place).then(finish).catch(finish);
  };

  const isReady = () => {
    const isPlaced = !isReturning && lostRows === undefined;

    return isPlaced && !isLoading() && isDrawn();
  };

  const ready = async () => {
    const end = performance.now() + readyLimit;

    await waitWhile(() => performance.now() < end && !isReady(), signal);

    isReturning = false;
    lostRows = undefined;
  };

  return { openRows, holdRow, start, isReturning: () => isReturning, ready };
};
