import type { FileDiffMetadata } from '@pierre/diffs';

import type { CommentKey } from '../../core/choices/choices.ts';
import { addLines, countLines, noLines } from '../../core/lineRanges.ts';
import type { LineRange } from '../../core/lineRanges.ts';
import type { Part } from '../../core/review.ts';
import { onMac } from '../../kit/keyboard/platform.ts';
import { setTip } from '../../kit/overlays/Tooltip.ts';
import { codeStyle, isSameStyle, lineHeight } from '../../kit/style/codeStyle.ts';
import type { CodeStyle } from '../../kit/style/codeStyle.ts';
import { pixels, rowHeights } from '../../kit/style/rowHeights.ts';
import { diffComments } from './comments/comments.ts';
import type { Writing } from './comments/comments.ts';
import { coverSelection, lastLine } from './comments/lines.ts';
import type { After, Comment, Covered, SelectedPage } from './comments/lines.ts';
import { coverRows, placeInRows } from './comments/rendered.ts';
import type { Cut } from './comments/words.ts';
import { currentLine } from './currentLine.ts';
import { attachHeader, dockInput, showViewed } from './fileHeader/fileHeader.ts';
import type { FileState } from './fileHeader/fileHeader.ts';
import { gapStore } from './gaps/gaps.ts';
import type { From, Gap, OldReaders, Shown } from './gaps/gaps.ts';
import { drawGap } from './gaps/row.ts';
import { nothingKept } from './keptReview.ts';
import type { KeptReview } from './keptReview.ts';
import { pagesIn, pageWith, placeIn } from './layout/place.ts';
import type { Layout } from './layout/place.ts';
import {
  blockKey as key,
  canvasHeight,
  canvasScale,
  dockedHeader,
  fileStart,
  isGap,
  placeOfPart,
  isPicture,
  layout,
  locate,
  scrollLanding,
  windowBlocks,
} from './layout/reviewLayout.ts';
import type { Block, Documents, FileEntry } from './layout/reviewLayout.ts';
import { newSpan } from './layout/rowLines.ts';
import {
  firstStop,
  isPending,
  markLines,
  rowDepths,
  rowFrom,
  rowTop,
  showViewedLines,
  stopIn,
  stopsIn,
} from './layout/stops.ts';
import type { Stop } from './layout/stops.ts';
import { depthIn, matchMarks, panTo, placeOf } from './matchMarks.ts';
import type { Search } from './matchMarks.ts';
import { pageCache } from './pages/pageCache.ts';
import { pagePrefetch } from './pages/pagePrefetch.ts';
import { pageRenderer } from './pages/pageRenderer/pageRenderer.ts';
import type { DiffSlot, Drawing } from './pages/pageRenderer/pageRenderer.ts';
import { linesOn, readRows } from './partMarks/changedRows.ts';
import type { PatchRow } from './partMarks/changedRows.ts';
import { commentButton, markButton, partMarks, pickIn, showMark } from './partMarks/partMarks.ts';
import type { Picked, PickedLines } from './partMarks/partMarks.ts';
import { selectionIndex } from './partMarks/selectionMenu.ts';
import type { Row } from './prose/markdown.ts';
import {
  loadDocument,
  loadPictures,
  renderRow,
  reveal,
  rowsToOpen,
  textOf,
} from './prose/prose.ts';
import type { DocumentView } from './prose/prose.ts';
import { showNotes, showRowMark, tieStart } from './prose/rowNotes.ts';
import { blockWith, codeFrom, numberOf, stretchesIn, withoutWhitespace } from './quietDiff.ts';
import { lineBelow, distanceTo } from './scroll/heldLine.ts';
import type { HeldLine } from './scroll/heldLine.ts';
import { horizontal } from './scroll/horizontal.ts';
import { keptView } from './scroll/keptView.ts';
import { findAgain, readLines, seenOn } from './scroll/sameLine.ts';
import type { ReadPage, SeenLine } from './scroll/sameLine.ts';
import { afterResize } from './scroll/settle.ts';
import { emptyCell, numberAt, numberCell } from './selection/codeRange.ts';
import type { Read } from './selection/copiedText.ts';
import type { Hunk } from './selection/picks.ts';
import { firstLineIn, selection } from './selection/selection.ts';
import type { Passage } from './selection/selection.ts';
import { watchSpace } from './spaceKey.ts';

interface Mounted {
  element: HTMLElement;
  block: Block;
  slot?: DiffSlot | undefined;
  controller: AbortController;
  loading?: boolean | undefined;
  top?: number | undefined;
  groupStart?: boolean | undefined;
  codeContinuation?: boolean | undefined;
  cardEnd?: boolean | undefined;
  headerButton?: HTMLButtonElement | undefined;
  expanded?: boolean | undefined;
  /** Measured vertical offsets of stops inside a wrapped page. */
  stopDepths?: Map<number, number> | undefined;
  markedFrom?: number | undefined;
  markedTo?: number | undefined;
  viewedMark?: number | undefined;
  commentMark?: number | undefined;
  /** Its page could not be read, so an error is in its place. */
  failed?: boolean | undefined;
}

interface Readers extends OldReaders {
  readonly page: Read;
  readonly base: Read;
  readonly before: Read;
  readonly after: Read;
}

/** The files that the reviewer has viewed, and those that changed since. */
interface Viewed {
  readonly viewed: readonly number[];
  readonly parts: readonly (typeof Part.Type)[];
  readonly changed: readonly number[];
  readonly cleared: readonly { readonly index: number; readonly changed: boolean }[];
  /** The files in Review, in order. */
  readonly waiting: readonly number[];
}

/** The files that are out of date, and whether each still differs from the base. */
export type Newer = readonly { readonly index: number; readonly differs: boolean }[];

/** How much a file shows, and which of its hidden lines are open. */
interface Told {
  readonly shown?: Shown;
  readonly opened: readonly LineRange[];
}

interface Choice extends CodeStyle {
  readonly layout: Layout | 'automatic';
  readonly wrap: boolean;
}

/** What is at the top of the screen, and how far it is scrolled past. */
interface Place {
  readonly anchor: Block | undefined;
  readonly delta: number;
  readonly order: readonly number[];
}

/** Whether whitespace changes are hidden, and the files that show them all the same. */
interface Whitespace {
  readonly hideWhitespace: boolean;
  readonly exposed: readonly number[];
}

/** Lines to comment on, and where the first of them is. */
interface About {
  readonly index: number;
  readonly covered: Covered;
  readonly first: PickedLines['first'];
  /** The page of the last one. */
  readonly last: Block;
}

/** One of the changes of a file, or its first or last one once its preview has loaded. */
type Change = number | 'first' | 'last';

const isSame = (a: Choice, b: Choice) =>
  a.layout === b.layout && a.wrap === b.wrap && isSameStyle(a, b);

const immediateOverscan = { behind: 240, ahead: 240, maxCodeRows: 360 };
const overscan = { behind: 600, ahead: 1600, maxCodeRows: 480 };
// Zoom can lower Chromium’s canvas limit. Scale against the scroll range it actually exposes.
const canvasLimit = 30_000_000;
// Below this height Chromium does not clamp the canvas at normal zoom, avoiding a layout read.
const safeCanvasHeight = 4_000_000;
const noteDelay = 80;
const idleDelay = 120;
/** How many files to read the old version of before they come near the screen. */
const filesAhead = { onward: 60, back: 20 };
const holdLimit = 300;
const subpixel = 0.5;

const dress = (element: HTMLElement, style: CodeStyle) => {
  for (const [name, value] of Object.entries(codeStyle(style))) {
    element.style.setProperty(name, value);
  }
};

/** An unseen card that measures whether each of two columns fits 80 characters. */
const columnRuler = () => {
  const card = document.createElement('div');
  const columns = document.createElement('div');

  card.className = 'columnRuler';
  card.append(columns);

  return {
    card,
    columns,
    fits: (style: CodeStyle) => {
      // The card has a style of its own, so that asking does not move the code on screen.
      dress(card, style);

      return columns.getBoundingClientRect().width <= card.clientWidth;
    },
  };
};

/** Whether a page still has the height planned for it, because it is not drawn. */
const isReserved = (element: HTMLElement) => element.style.height.endsWith('px');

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

/** What the reader did with each file that changed after that. */
const sinceOf = ({ changed, cleared }: Viewed) => {
  const again = cleared.filter((file) => file.changed);

  return new Map([
    ...changed.map((index) => [index, 'viewed'] as const),
    ...again.map(({ index }) => [index, 'cleared'] as const),
  ]);
};

/** Whether some of the diff could not be read. Unchanged code that the reader opened does not count. */
const lacksChanges = (item: Mounted | undefined) =>
  item?.failed === true && item.block.gap === undefined;

const cacheSize = 64;

/** How many pages to look through for a line at once, the closest to its earlier place first. */
const pagesAtOnce = 40;

/** How long a newer review can take to draw before it shows anyway, in milliseconds. */
const readyLimit = 2000;
const readyStep = 16;

const waitForStep = () =>
  new Promise((resolve) => {
    setTimeout(resolve, readyStep);
  });

/** How far from the left the colored edge of a change reacts where there is no line number. */
const edgeWidth = 12;

/** How far from the left a line number starts, or nothing in a cell without one. */
const numberStart = (cell: HTMLElement) => {
  const number = cell.querySelector('[data-line-number-content]');

  if (!number) {
    return undefined;
  }

  const text = document.createRange();

  text.selectNodeContents(number);

  return text.getBoundingClientRect().left - cell.getBoundingClientRect().left;
};

/** How many changes from the top of the screen to look at for one that is not viewed. */
const mostShown = 40;

/** The numbers of hidden lines in both versions. */
const hiddenLines = ({ old, next, lines }: Pick<Gap, 'old' | 'next' | 'lines'>) => ({
  old: [old, old + lines - 1] as const,
  new: [next, next + lines - 1] as const,
});

/** Whether a block is a row of a rendered document that shows text. */
const isText = ({ row }: Block) => row !== undefined && !row.gap && row.parts.length > 0;

const isNear = ({ top, height }: Block, view: { top: number; height: number }) =>
  top < view.top + view.height + overscan.ahead && top + height > view.top - overscan.ahead;

const firstRow = ({ rows, side, first }: SelectedPage & { readonly rows: readonly PatchRow[] }) =>
  linesOn(rows, side)[first?.line ?? 0]?.row ?? 0;

/** The room above a change, for the lines that come before it. */
const leadLines = 3;

export const viewport = (
  root: HTMLElement,
  given: readonly FileEntry[],
  { page: read, base, before, after, ...old }: Readers,
  report: {
    active: (index: number) => void;
    /** Which files were on screen at the end, once the reader leaves it. */
    passedEnd: (files: readonly number[]) => void;
    /** A change was reached, at a line or a removed line of a file, or at 0 when it has none. */
    reached: (index: number, line: number, removed: boolean) => void;
    closed: (indices: readonly number[]) => void;
    shown: (now: ReadonlyMap<number, Told>) => void;
    layout: (drawn: Layout) => void;
    copying: (step: 'started' | 'failed') => void;
    /** There is something to copy, or no longer. */
    offering: (available: boolean) => void;
    /** The checkbox of a file was clicked. */
    view: (index: number) => void;
    /** The button that moves a file to or from Review was clicked. */
    review: (index: number) => void;
    putOff: (index: number) => void;
    turned: (index: number) => void;
    /** Space was pressed at a viewed file, which only V takes back. */
    skipped: (index: number) => void;
    /** There is no change after the last one (1), or before the first one (-1). */
    passed: (index: number, direction: 1 | -1) => void;
    escaped: () => void;
    /** Answers where the reader is, at a line of the new version of a file. */
    located: (index: number, line: number) => void;
    /** The button for whitespace changes of a file was clicked. */
    whitespace: (index: number) => void;
    /** Lines were marked, or their marks were taken away. */
    lines: (picked: readonly Picked[], viewed: boolean, go: boolean) => void;
    /** The text of a comment changed. */
    commented: (comment: Comment) => void;
    /** A comment was deleted or emptied, with the text to bring back. */
    uncommented: (comment: Comment) => void;
  },
  initial: Choice &
    Viewed &
    Whitespace & {
      readonly listed: readonly number[];
      readonly rendered: boolean;
      readonly comments: readonly Comment[];
      readonly commentKey: typeof CommentKey.Type;
      readonly newer: Newer;
      readonly updated: readonly number[];
      /** What to go on from, when this replaces an older version of the review. */
      readonly kept?: KeptReview;
    },
): {
  visit: (index: number) => void;
  /** Opens a closed file. */
  open: (index: number) => void;
  pick: (index: number) => void;
  turnFile: () => void;
  /** Does what Space does. */
  part: () => void;
  step: (direction: 1 | -1) => void;
  /** Goes to the first change of a file, or to its start when it has none. */
  first: (index: number) => void;
  last: (index: number) => void;
  arrange: (next: readonly number[]) => void;
  choose: (next: Choice) => void;
  /** Saves comments with another key from now on. */
  saveWith: (next: typeof CommentKey.Type) => void;
  /** Shows each file with or without its whitespace changes. */
  hide: (next: Whitespace) => void;
  /** Says in the headers which files are out of date, and which came with the last load. */
  sayStates: (next: { readonly newer: Newer; readonly updated: readonly number[] }) => void;
  toggle: (index: number) => void;
  /** Shows all code of a file, or hides the unchanged code again. */
  turnWhole: (index: number) => void;
  foldAll: (closed: boolean) => void;
  mark: (next: Viewed) => void;
  search: (next: Search | undefined) => void;
  /** Goes to the current match, and opens its file. */
  match: () => void;
  copy: () => void;
  /** Asks where the reader is, in one file, or anywhere for -1. */
  locate: (index: number) => void;
  /** Starts a comment on what is selected, or on the current change. */
  comment: () => void;
  showComments: (next: readonly Comment[]) => void;
  /** Says what is in the boxes of the comments, for a newer version to go on with. */
  writing: (known: readonly Comment[]) => Writing;
  /** Reads the page of a comment, so that it can take the cursor at once. The closest come first. */
  findPage: (id: string, part: number) => Promise<ReturnType<typeof key> | undefined>;
  write: (older: Writing, page?: ReturnType<typeof key>) => void;
  /** Says where the reader is and what they opened. */
  keep: () => Omit<KeptReview, 'sameBase'>;
  /** Waits until the code at the kept place is drawn, unless that takes too long. */
  ready: () => Promise<void>;
  /** Puts this version on screen after it was held back. */
  show: () => void;
  close: () => void;
} => {
  const controller = new AbortController();
  const { signal } = controller;
  const dock = document.createElement('div');
  const node = document.createElement('div');
  const focusRing = document.createElement('div');

  dock.className = 'fileDock';
  dock.style.height = pixels(rowHeights.windowHeader);
  node.className = 'diff';
  node.tabIndex = 0;
  focusRing.className = 'diffFocus';
  focusRing.setAttribute('aria-hidden', 'true');
  root.replaceChildren(dock, node, focusRing);
  dockInput(dock, node, signal);

  let whitespace: Whitespace = initial;

  const isHiding = (index: number) =>
    whitespace.hideWhitespace && !whitespace.exposed.includes(index);

  const entryOf = (file: FileEntry, index: number) =>
    isHiding(index) ? withoutWhitespace(file) : file;

  /** The files with the diff that is drawn now. */
  const files = given.map(entryOf);

  const { kept: older = nothingKept } = initial;

  const gaps = gapStore(
    files,
    read,
    old,
    signal,
    (index) => {
      actions.noteLearned(index);
    },
    older.opened,
  );

  const cache = pageCache(gaps.read);
  const ruler = columnRuler();

  node.append(ruler.card);

  let choice: Choice = initial;
  let { commentKey } = initial;

  const wantedDrawing = (): Drawing => {
    const { layout: wanted, wrap, font, textSize, tabWidth } = choice;
    const style = { font, textSize, tabWidth };
    const fitting = ruler.fits(style) ? 'split' : 'unified';

    return { layout: wanted === 'automatic' ? fitting : wanted, wrap, ...style };
  };

  let drawing = wantedDrawing();

  const rowHeight = () => lineHeight(drawing.textSize);

  dress(node, drawing);

  const renderer = pageRenderer(drawing);

  renderer.preload(files.map((file) => file.path));

  const heights = new Map<number, number>();
  const passages = new WeakMap<Element, Passage>();
  let { listed } = initial;

  const { paint, light, select, isPicking, retain, forget, copy, selected, clear } = selection(
    root,
    node,
    cache.load,
    signal,
    passages,
    (element) => rowNodes.get(element),
    () => plan.pages,
    (part) => placeOfPart(plan.blocks, part),
    report.copying,
    report.offering,
    () => {
      actions.showSelected();
    },
    (event) => {
      const stop = actions.edgeAt(event);

      return stop && marks.hunkOf(stop);
    },
  );

  const pan = horizontal();
  const collapsed = new Set<number>();
  let viewed = new Set(initial.viewed);
  let changedSince = sinceOf(initial);
  let newer = new Map(initial.newer.map(({ index, differs }) => [index, differs]));
  let updated = new Set(initial.updated);
  let queued = initial.waiting;
  /** How far the diff scrolled because other files came and went, and not the reader. */
  let rearranged = 0;

  const documents: Documents = {
    rendered: new Set(),
    loaded: new Map(),
    measured: new WeakMap(),
    estimates: new Map(),
  };

  const expansions = new Map<number, Set<number>>();

  const failed = new Set<number>();
  const targets = new Map<number, number>();
  const rowNodes = new WeakMap<Element, Row>();

  for (const [index, file] of files.entries()) {
    if (file.closed === true) {
      collapsed.add(index);
    }

    const isDocument = file.markdown === true || file.image === true;

    const opensRendered = isDocument
      ? (older.rendered.get(index) ?? initial.rendered)
      : isPicture(file);

    if (opensRendered) {
      documents.rendered.add(index);
    }
  }

  const makePlan = () =>
    layout(files, collapsed, heights, documents, listed, drawing.layout, gaps, rowHeight());

  let plan = makePlan();
  const startOf = (index: number) => plan.starts.get(index) ?? 0;
  const mounted = new Map<ReturnType<typeof key>, Mounted>();
  const track = document.createElement('div');
  const spacer = document.createElement('div');
  const stage = document.createElement('div');
  const canvas = document.createElement('div');

  track.className = 'track';
  stage.className = 'stage';
  canvas.className = 'canvas';
  stage.append(canvas);
  track.append(spacer, stage);
  node.append(track);

  let current = -1;
  let reported = -1;

  const shownOf = (index: number): Shown | undefined => {
    if (!documents.rendered.has(index)) {
      return gaps.shown(index);
    }

    if (documents.loaded.get(index)?.visible.some(({ gap }) => gap) === true) {
      return 'part';
    }

    const isOpened = (expansions.get(index)?.size ?? 0) > 0;

    return documents.loaded.has(index) && isOpened ? 'whole' : undefined;
  };

  /** The hidden lines of a file that are open, unless it is a document that is not here now. */
  const openedOf = (index: number): readonly LineRange[] | undefined => {
    if (!documents.rendered.has(index)) {
      return addLines({ old: [], new: gaps.openedIn(index) }).new;
    }

    const view = documents.loaded.get(index);

    const spans = Array.from(view?.expanded ?? []).flatMap((place): LineRange[] => {
      const row = view?.rows[place];
      const span = row && newSpan(row);

      return span && span.start < span.end ? [[span.start + 1, span.end]] : [];
    });

    return view && addLines({ old: [], new: spans }).new;
  };

  const told = new Map<number, Told>();

  /** Until the document loads, keep the last reported open lines, if any. */
  const toldNow = (index: number): Told => {
    const shown = shownOf(index);
    const opened = openedOf(index) ?? told.get(index)?.opened ?? [];

    return { ...(shown ? { shown } : {}), opened };
  };

  const reportShown = (indices: Iterable<number>) => {
    const changed = new Map<number, Told>();

    for (const index of indices) {
      const last = told.get(index);
      const now = toldNow(index);
      const isSameLines = String(last?.opened ?? []) === String(now.opened);

      if (last?.shown !== now.shown || !isSameLines) {
        told.set(index, now);
        changed.set(index, now);
      }
    }

    // Many files can change at once, so they go together.
    if (changed.size > 0) {
      report.shown(changed);
    }
  };

  const whitespaceOf = (index: number): 'hidden' | 'shown' | undefined => {
    if (!whitespace.hideWhitespace || !files[index]?.quiet) {
      return undefined;
    }

    return isHiding(index) ? 'hidden' : 'shown';
  };

  const stateOf = (index: number): FileState | undefined => {
    const differs = newer.get(index);

    if (differs !== undefined) {
      return differs ? 'outdated' : 'settled';
    }

    return changedSince.get(index) ?? (updated.has(index) ? 'updated' : undefined);
  };

  const headerState = (index: number) => {
    const hasHiddenEdits = documents.loaded.get(index)?.rows.some((row) => row.hidden) ?? false;

    return {
      ...actions,
      rendered: documents.rendered.has(index),
      failed: failed.has(index),
      hidden: hasHiddenEdits,
      shown: shownOf(index),
      viewed: viewed.has(index),
      state: stateOf(index),
      waiting: queued.includes(index),
      last: queued.at(-1) === index,
      left: marks.left(index),
      whitespace: whitespaceOf(index),
      view: report.view,
      turnReview: report.review,
      putOff: report.putOff,
      turnWhitespace: report.whitespace,
    };
  };

  let pendingVisible = 0;
  let scrollDirection: 1 | -1 = 1;
  let lastScrollTop = 0;
  let lastDrawnTop = -1;
  let lastDrawnPhysicalTop = 0;
  let lastDrawnHeight = -1;
  let lastDrawnPlan: typeof plan | undefined;
  let needsResize = false;
  let settleScheduled = false;

  const prefetcher = pagePrefetch({
    signal,
    cache,
    renderer,
    documents,
    expansions,
    failed,
    readers: { base, before, after },
    getBlocks: () => plan.blocks,
    isMounted: (block) => mounted.has(key(block)),
    isVisibleLoading: () => pendingVisible > 0,
  });

  // What waits for the page at the top, because only a drawn page tells which line is there.
  const waiting: (() => void)[] = [];

  const resume = () => {
    waiting.splice(0).forEach((action) => {
      action();
    });
  };

  const settle = () => {
    settleScheduled = false;

    if (!signal.aborted) {
      actions.finishSwap();

      if (chosen?.settling === true || held !== undefined) {
        actions.settleLine();
      }

      resume();
    }
  };

  const scheduleSettle = () => {
    if (!settleScheduled) {
      settleScheduled = true;
      queueMicrotask(settle);
    }
  };

  const startForeground = (item: Mounted) => {
    if (item.loading === true) {
      return;
    }

    item.loading = true;
    pendingVisible++;
    prefetcher.pause();
  };

  const finishForeground = (item: Mounted) => {
    if (item.loading !== true) {
      return;
    }

    item.loading = false;
    scheduleSettle();
    pendingVisible = Math.max(0, pendingVisible - 1);

    if (pendingVisible === 0) {
      prefetcher.schedule();
    }
  };

  const pendingRepaint = new Set<Mounted>();
  let repaintScheduled = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  const flushRepaint = () => {
    repaintScheduled = false;

    if (signal.aborted || pendingRepaint.size === 0) {
      pendingRepaint.clear();

      return;
    }

    const items = Array.from(pendingRepaint);

    pendingRepaint.clear();

    const height = lastDrawnHeight >= 0 ? lastDrawnHeight : node.clientHeight;
    const physicalTop = lastDrawnHeight >= 0 ? lastDrawnPhysicalTop : node.scrollTop;
    const top = lastDrawnHeight >= 0 ? lastDrawnTop : landing.read(physicalTop, scale, maximum);

    activeView = { top, physicalTop, height };

    try {
      paint();
      actions.markChange(items);
      actions.markComments(items);
    } finally {
      activeView = undefined;
    }

    actions.placeAfterDraw();
  };

  const scheduleRepaint = (item: Mounted) => {
    pendingRepaint.add(item);

    if (!repaintScheduled) {
      repaintScheduled = true;
      queueMicrotask(flushRepaint);
    }
  };

  /**
   * Reads what hidden lines say before they come near, because a row that changes in view flashes.
   * What is behind can move the code in view, so it waits until the scroll stops.
   */
  const followGaps = (near: ReadonlySet<number>) => {
    const order = plan.headers.map(({ index }) => index);
    const places = Array.from(near, (index) => order.indexOf(index)).filter((place) => place >= 0);
    const first = Math.min(...places);
    const last = Math.max(...places);

    const above = (count: number) => order.slice(Math.max(0, first - count), first).toReversed();
    const below = (count: number) => order.slice(last + 1, last + 1 + count);
    const isDown = scrollDirection > 0;
    const { onward, back } = filesAhead;

    clearTimeout(idleTimer);

    if (places.length === 0) {
      gaps.follow(near);

      return;
    }

    const ahead = isDown ? below(onward) : above(onward);

    gaps.follow(near, ahead);

    idleTimer = setTimeout(() => {
      if (!signal.aborted) {
        const behind = isDown ? above(back) : below(back);

        gaps.follow(near, [...ahead, ...behind]);
      }
    }, idleDelay);
  };

  const displayCode = (item: Mounted, block: Block, text: string) => {
    const { element } = item;

    const repaint = () => {
      const shadow = element.querySelector('diffs-container')?.shadowRoot;

      item.markedFrom = undefined;
      item.markedTo = undefined;
      item.viewedMark = undefined;
      item.commentMark = undefined;
      item.stopDepths = undefined;

      if (!drawing.wrap) {
        shadow?.querySelectorAll<HTMLElement>('pre > code').forEach((code) => {
          const side = code.hasAttribute('data-deletions') ? 'left' : 'right';

          pan(code, block.index + ':' + side, item.controller.signal);
        });
      }

      if (activeView) {
        fresh.push(item);
      } else {
        scheduleRepaint(item);
      }

      matches.show(item);
    };

    const status = { drawn: false };

    const drawn = () => {
      status.drawn = true;
      element.style.height = 'auto';
      observer.observe(element);
      finishForeground(item);
    };

    // The first diff waits for the highlighter. Until it is drawn, keep the reserved height.
    item.slot = renderer.mount(element, block, text, {
      paint: repaint,
      drawn,
      notesOn: (diff) => actions.notesOn(block, diff),
    });

    if (!status.drawn) {
      startForeground(item);
    }
  };

  const loadPreview = ({ index, file }: Block, ending: AbortSignal) => {
    const preloaded = prefetcher.adoptDoc(index, ending);

    if (preloaded) {
      return preloaded;
    }

    if (file.picture === true) {
      return loadPictures(index, before, after, ending);
    }

    return loadDocument(index, file, base, cache.load, ending, expansions.get(index));
  };

  const closedRows = new Map(older.openedRows);
  /** The rows of a document to find again once it has loaded. */
  let lostRows: NonNullable<KeptReview['place']> | undefined;
  let hasFoundRow = false;

  /** Opens the hidden rows that were open in the older version of the review. */
  const openKeptRows = (index: number, view: DocumentView) => {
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

  /** Puts the first row back that the document still has, or its start. */
  const holdKeptRow = (index: number) => (): boolean => {
    const place = lostRows;

    if (place?.index !== index) {
      return false;
    }

    lostRows = undefined;
    const rows = documents.loaded.get(index)?.visible ?? [];

    hasFoundRow = place.rows.some(({ text, top }) => {
      const row = rows.find((other) => !other.gap && textOf(other) === text);

      return row !== undefined && actions.pin(row, top);
    });

    return hasFoundRow;
  };

  const attachLoading = (block: Block, item: Mounted) => {
    const { element } = item;
    const { index } = block;

    element.textContent = 'Reading preview…';
    element.style.height = block.height + 'px';

    const ready = prefetcher.takeDoc(index);
    const loading = ready ? Promise.resolve(ready) : loadPreview(block, item.controller.signal);

    if (!ready) {
      startForeground(item);
    }

    loading
      .then((view) => {
        finishForeground(item);

        if (item.controller.signal.aborted) {
          return;
        }

        documents.loaded.set(index, view);
        openKeptRows(index, view);
        const destination = current === index ? targets.get(index) : undefined;

        targets.delete(index);
        actions.refresh(index, destination, holdKeptRow(index));
      })
      .catch(() => {
        finishForeground(item);

        if (item.controller.signal.aborted) {
          return;
        }

        failed.add(index);
        actions.switchMode(index, false);
      });
  };

  const attachRow = (block: Block, row: Row, item: Mounted) => {
    const { element } = item;
    const { index } = block;

    rowNodes.set(element, row);
    element.dataset.height = String(block.height);

    const open = (from: From) => {
      actions.openRows(item.block, row, from);
    };

    renderRow(element, row, open, item.controller.signal);
    fresh.push(item);

    const text = element.querySelector('.prose');
    const passage = documents.loaded.get(index)?.passages.get(row);

    if (text instanceof HTMLElement && row.tableStart !== undefined) {
      pan(text, index + ':table:' + row.tableStart, item.controller.signal);
    }

    if (text && passage) {
      passages.set(text, passage);
    }

    observer.observe(element);
    matches.show(item);
  };

  const fillGap = ({ block, element }: Mounted) => {
    const { hidden } = gaps.partsOf(block.index, block.gap ?? 0);

    if (hidden) {
      drawGap(element, { ...hidden, heading: gaps.headingOf(hidden) }, (from) => {
        actions.openGap(block.index, hidden.gap, from);
      });
    }
  };

  const attachCode = (block: Block, item: Mounted) => {
    const { element } = item;

    element.dataset.page = String(block.page);

    element.dataset.height = String(block.height);
    element.style.height = block.height + 'px';

    const cached = cache.peek(block.page);

    if (cached !== undefined || renderer.hasRendered(block.page)) {
      displayCode(item, block, cached ?? '');

      return;
    }

    element.textContent = 'Loading…';
    element.classList.add('pageLoading');
    startForeground(item);

    cache
      .load(block.page, item.controller.signal)
      .then((text) => {
        if (mounted.get(key(block)) !== item) {
          finishForeground(item);
        } else {
          displayCode(item, block, text);
        }
      })
      .catch(() => {
        finishForeground(item);
        item.failed = true;
        element.classList.remove('pageLoading');
        element.textContent = 'Cannot load diff. Reload the review.';
        actions.noteLine();
      });
  };

  const attach = (block: Block, anchorElement: Element | null = null) => {
    const element = document.createElement('div');
    const item: Mounted = { element, block, controller: new AbortController() };

    mounted.set(key(block), item);
    canvas.insertBefore(element, anchorElement);

    if (block.page < 0) {
      attachHeader(block, element, headerState(block.index));
      reportShown([block.index]);

      return;
    }

    element.className = 'page';

    if (isGap(block)) {
      element.classList.add('gapRow');
      element.style.height = pixels(block.height);
      fillGap(item);
    } else if (block.loading === true) {
      attachLoading(block, item);
    } else if (block.row) {
      attachRow(block, block.row, item);
    } else {
      attachCode(block, item);
    }
  };

  const prune = (needed: Set<ReturnType<typeof key>>) => {
    for (const [block, item] of mounted) {
      if (needed.has(block)) {
        continue;
      }

      if (item.element.contains(document.activeElement)) {
        node.focus({ preventScroll: true });
      }

      pendingRepaint.delete(item);
      finishForeground(item);
      item.controller.abort();
      matches.drop(item.element);

      if (item.slot) {
        renderer.release(item.slot, item.block);
      }

      observer.unobserve(item.element);
      item.element.remove();
      mounted.delete(block);
    }
  };

  const matches = matchMarks((index) => documents.loaded.get(index)?.visible ?? []);

  let searching: Search | undefined;

  let scale = 1;
  let maximum = 0;
  /** A block that stays at its place on screen until the reader scrolls. */
  let pinned: { key: ReturnType<typeof key>; scroll: number } | undefined;
  let held: (HeldLine & { readonly index: number; scroll: number }) | undefined;

  // A file near the end cannot reach the top, so the picked file stays the active one until the
  // reader scrolls away.
  let chosen:
    | {
        index: number;
        change?: Change;
        /** The line jumped to, which another layout can join with the change above it. */
        line?: number;
        /** It is the current match, and whether a long line was panned to show it. */
        match?: 'found' | 'panned';
        /** How far below the top the header stays, when it does not go to the top. */
        below?: number;
        settling: boolean;
        scroll: number;
        viewport: number;
      }
    | undefined;

  /** What was at the top before it was left out, while the reader stays where that led. */
  let lost: (Place & { scroll: number }) | undefined;

  let announced: typeof chosen;
  let marked: Stop | undefined;
  /** Rows of documents that came on screen and do not show their marks yet. */
  let fresh: Mounted[] = [];

  let known: { readonly plan: typeof plan; readonly stops: readonly Stop[] } | undefined;

  const landing = scrollLanding();
  let activeView: { top: number; physicalTop: number; height: number } | undefined;
  let viewedVersion = 1;

  const viewHeight = () => activeView?.height ?? node.clientHeight;
  const physicalScrollTop = () => activeView?.physicalTop ?? node.scrollTop;
  const scrollPosition = () => activeView?.top ?? landing.read(node.scrollTop, scale, maximum);

  const trackChosen = () => {
    if (chosen) {
      chosen.scroll = physicalScrollTop();
      chosen.viewport = viewHeight();
    }
  };

  const checkChosen = () => {
    if (!chosen || node.scrollTop === chosen.scroll) {
      return;
    }

    // A taller window pulls the end of the review down without the reader scrolling.
    const resized = node.clientHeight !== chosen.viewport;
    const atEnd = node.scrollTop >= node.scrollHeight - node.clientHeight - 1;

    if (!resized || !atEnd) {
      chosen = undefined;
    }
  };

  // Once the reader works inside a file, content that loads later must not move it.
  const stopSettling = () => {
    if (!chosen) {
      return;
    }

    chosen.settling = false;

    // A change that is not known yet would be marked without going there.
    if (typeof chosen.change === 'string') {
      delete chosen.change;
    }
  };

  const seek = (top: number) => {
    node.scrollTop = top / scale;
    landing.record(node.scrollTop, top);

    if (activeView) {
      activeView.physicalTop = node.scrollTop;
      activeView.top = landing.read(node.scrollTop, scale, maximum);
    }

    trackChosen();
  };

  let lastPlanTop = -1;
  let lastViewportHeight = -1;

  const resize = (force = false) => {
    const currentHeight = viewHeight();

    if (!force && plan.top === lastPlanTop && currentHeight === lastViewportHeight) {
      return;
    }

    lastPlanTop = plan.top;
    lastViewportHeight = currentHeight;
    const height = canvasHeight(plan.top, currentHeight);

    maximum = height - currentHeight;
    track.style.height = Math.min(height, canvasLimit) + 'px';

    if (height <= safeCanvasHeight) {
      scale = 1;
    } else {
      scale = canvasScale(height, currentHeight, node.scrollHeight - currentHeight);
    }

    trackChosen();
  };

  /** The held line, unless the reader has scrolled since. */
  const checkHeld = () =>
    held !== undefined && held.scroll === scrollPosition() ? held : undefined;

  const drawnPage = (page: number) =>
    mounted.get(page)?.element.querySelector('diffs-container')?.shadowRoot ?? undefined;

  const listStops = () => {
    if (known?.plan !== plan) {
      known = { plan, stops: stopsIn(plan.blocks, drawing.layout) };
    }

    return known.stops;
  };

  const marks = partMarks({
    diffOf: renderer.diffOf,
    documents,
    cache,
    blocks: () => plan.blocks,
    stops: listStops,
    layout: () => drawing.layout,
  });

  marks.set(viewed, initial.parts);

  /** Grows when other comments are there, or another one is lit up. */
  let commentVersion = 1;

  const comments = diffComments({
    layout: () => drawing.layout,
    saveKey: () => commentKey,
    report: { changed: report.commented, dropped: report.uncommented },
    place: () => {
      actions.placeComments();
    },
    paint: () => {
      commentVersion++;
      actions.markComments(Array.from(mounted.values()));
    },
    leave: () => {
      node.focus({ preventScroll: true });
    },
    isAway: () => {
      const { activeElement } = document;

      return activeElement !== document.body && !node.contains(activeElement);
    },
    signal,
  });

  /** What is around a page of code in its file, because hidden lines can have comments. */
  const aroundOf = (block: Block): { readonly isFirst: boolean; readonly after: After } => {
    const place = plan.blocks.indexOf(block);
    const next = plan.blocks[place + 1];

    const start = plan.blocks.findIndex(
      ({ index, rows }) => index === block.index && rows !== undefined,
    );

    const isFirst = start === place;

    if (next?.index !== block.index || next.page < 0) {
      return { isFirst, after: 'end' };
    }

    const { hidden } = next.rows === undefined ? gaps.partsOf(next.index, next.gap ?? 0) : {};

    return { isFirst, after: hidden ? hiddenLines(hidden) : 'page' };
  };

  /** A page can finish loading after the plan that it was asked for. */
  const notesOn = (asked: Block, diff: FileDiffMetadata) => {
    const block = plan.blocks.find((other) => key(other) === key(asked));

    return block ? comments.notesOn(block, diff, aroundOf(block)) : [];
  };

  const firstStopIn = (index: number) => {
    const start = startOf(index);

    return firstStop(listStops(), ({ block }) => block.top < start);
  };

  /** The change last jumped to. A preview can turn out to have none, so then the search goes on. */
  const chosenStop = (): Stop | undefined => {
    if (chosen?.change === undefined) {
      return undefined;
    }

    const { index, change } = chosen;
    const stops = listStops();
    const first = firstStopIn(index);

    if (typeof change === 'number') {
      const stop = stops[first + change];

      return stop?.block.index === index ? stop : undefined;
    }

    const start = startOf(index);
    const nextFile = firstStop(stops, ({ block }) => startOf(block.index) <= start);
    const place = change === 'first' ? first : nextFile - 1;
    const stop = stops[place];

    if (stop) {
      chosen.index = stop.block.index;

      if (!isPending(stop)) {
        chosen.change = place - firstStopIn(chosen.index);
      }
    }

    return stop;
  };

  const stopsOfBlock = (block: Block): Stop[] => {
    const stops = listStops();
    const first = firstStop(stops, (stop) => stop.block.top < block.top);
    const result: Stop[] = [];

    for (let place = first; stops[place]?.block === block; place++) {
      const stop = stops[place];

      if (stop && stop.line > 0) {
        result.push(stop);
      }
    }

    return result;
  };

  const isUnwrapped = ({ block, element, slot }: Mounted): boolean => {
    // A comment pushes down the lines below it.
    if (slot && slot.notes.length > 0) {
      return false;
    }

    if (!drawing.wrap) {
      return true;
    }

    const planned = element.dataset.height;
    const isMeasured = planned !== undefined && !isReserved(element);

    return (
      block.rows !== undefined &&
      isMeasured &&
      Math.abs(Number(planned) - block.rows * rowHeight()) < subpixel
    );
  };

  const measureItemStops = (item: Mounted): Map<number, number> | undefined => {
    if (item.stopDepths) {
      return item.stopDepths;
    }

    if (isUnwrapped(item)) {
      return undefined;
    }

    const drawn = drawnPage(item.block.page);

    if (!drawn) {
      return undefined;
    }

    const rows = stopsOfBlock(item.block).map((stop) => stop.row);
    const stopRows = new Set(rows);
    const containerTop = item.element.getBoundingClientRect().top;
    const depths = rowDepths(drawn, drawing.layout, stopRows, containerTop);

    item.stopDepths = depths;

    return depths;
  };

  /** Wrapped pages whose changes are at a guess, until the draw is done. */
  const unmeasured = new Set<Mounted>();

  const measureStops = (items: Iterable<Mounted>) => {
    for (const item of items) {
      item.stopDepths = undefined;
      measureItemStops(item);
    }
  };

  const measuredDepth = (item: Mounted, drawn: ShadowRoot, row: number): number | undefined => {
    const measured = measureItemStops(item)?.get(row);

    if (measured !== undefined) {
      return measured;
    }

    const top = rowTop(drawn, drawing.layout, row);

    return top === undefined ? undefined : top - item.element.getBoundingClientRect().top;
  };

  /** How far below the top of its block a change is. Until its page is drawn, that is a guess. */
  const depthOf = ({ block, row }: Pick<Stop, 'block' | 'row'>): number => {
    const item = mounted.get(key(block));

    if (!item || block.rows === undefined || isUnwrapped(item)) {
      return row * rowHeight();
    }

    const cached = item.stopDepths?.get(row);

    if (cached !== undefined) {
      return cached;
    }

    const drawn = drawnPage(block.page);

    const measured =
      drawn && activeView === undefined ? measuredDepth(item, drawn, row) : undefined;

    if (measured !== undefined) {
      return measured;
    }

    // A page that cannot load says so in its first row.
    const isMissing = item.loading === false && !drawn;

    return isMissing ? 0 : row * rowHeight();
  };

  const topOf = (stop: Stop) => stop.block.top + depthOf(stop);

  /** Where to scroll for a change. The start of a file has no lines of its own above it. */
  const landingOf = (stop: Stop) =>
    Math.max(startOf(stop.block.index), topOf(stop) - leadLines * rowHeight());

  const matchPlace = () =>
    chosen?.match && searching && placeOf(searching, plan.blocks, drawing.layout);

  const matchTop = () => {
    const place = matchPlace();

    if (!place) {
      return undefined;
    }

    const { block } = place;
    const item = mounted.get(key(block));
    const range = item && matches.rangeIn(item.element);
    const guess = block.rows === undefined ? 0 : depthOf(place);
    const depth = range ? depthIn(range, item.element) : guess;

    return Math.max(startOf(block.index), block.top + depth - leadLines * rowHeight());
  };

  const chosenTop = (index: number) => {
    if (chosen?.below !== undefined) {
      return startOf(index) - chosen.below;
    }

    const match = matchTop();

    if (match !== undefined) {
      return match;
    }

    const stop = chosenStop();

    return stop ? landingOf(stop) : startOf(index);
  };

  /** Folding or redrawing can move a change or match. Resume navigation from the visible lines. */
  const forgetChange = (index: number) => {
    if (chosen?.index === index) {
      delete chosen.change;
      delete chosen.match;
    }
  };

  const stopAfter = (stop: Stop) => {
    const stops = listStops();

    return stops[stops.indexOf(stop) + 1];
  };

  /** The first change below the top of the screen, or the last one above it. */
  const stopFromScreen = (direction: number) => {
    // A picked file near the end can start further down than the top of the screen.
    const start = chosen ? startOf(chosen.index) : 0;
    const top = Math.max(scrollPosition(), start);
    const below = firstStop(listStops(), (stop) => topOf(stop) < top - 1);

    return direction > 0 ? below : below - 1;
  };

  const isShown = (stop: Stop) => {
    const top = topOf(stop) - scrollPosition();

    return top >= -1 && top < viewHeight();
  };

  /** The last change that starts at or above a row. */
  const stopAt = ({ block, row }: PickedLines['first']) => {
    const stops = listStops();

    const place = firstStop(stops, (stop) => {
      const isHere = stop.block.top === block.top && stop.row <= row;

      return isHere || stop.block.top < block.top;
    });

    return stops[place - 1];
  };

  const places = currentLine({
    files,
    documents,
    cache,
    diffOf: renderer.diffOf,
    blocks: () => plan.blocks,
    layout: () => drawing.layout,
    stopAt,
  });

  const matchStop = (): Stop | undefined => {
    const line = searching?.lines[searching.row];
    const place = matchPlace();
    const stop = place && line?.kind !== 'unchanged' ? stopAt(place) : undefined;

    return stop?.block.index === line?.file ? stop : undefined;
  };

  /** The change that Space marks: the one last jumped to, or the first on screen that is left. */
  const currentStop = (): Stop | undefined => {
    const jumped = chosenStop() ?? matchStop();

    if (jumped) {
      return jumped;
    }

    const index = chosen?.index ?? current;
    const stops = listStops();
    const first = stops[firstStopIn(index)];
    const below = stopFromScreen(1);
    const next = stops[below];

    if (next?.block.index === index && isShown(next)) {
      // Otherwise Space would take back a mark that the reader did not point at.
      const left = stops.slice(below, below + mostShown).find((stop) => !marks.isStopViewed(stop));

      return left?.block.index === index && isShown(left) ? left : next;
    }

    const above = stops[below - 1];

    // A long change can start above the screen.
    return [above, next, first].find((stop) => stop?.block.index === index);
  };

  const isRowViewed = ({ index, row }: Block) => {
    if (row?.changed !== true) {
      return false;
    }

    const lines = row.lines ?? noLines;

    return countLines(lines) > 0 ? marks.isViewed([{ index, lines }]) : viewed.has(index);
  };

  const markDrawnPage = (item: Mounted, drawn: ShadowRoot, from: number, to: number) => {
    if (item.markedFrom !== from || item.markedTo !== to) {
      markLines(drawn, drawing.layout, from, to);
      item.markedFrom = from;
      item.markedTo = to;
    }

    if (item.viewedMark !== viewedVersion) {
      showViewedLines(drawn, marks.viewed(item.block.index));
      item.viewedMark = viewedVersion;
    }

    if (activeView && item.stopDepths === undefined && !isUnwrapped(item)) {
      unmeasured.add(item);
    }
  };

  const markItem = (item: Mounted, stop: Stop | undefined, next: Stop | undefined) => {
    const { block, element } = item;
    const inside = block.index === stop?.block.index;
    const from = inside ? rowFrom(stop, block) : Infinity;
    const to = rowFrom(next, block);
    const drawn = block.row ? undefined : drawnPage(block.page);
    const whole = (block.row?.changed ?? true) && !drawn;

    element.toggleAttribute('data-current', whole && from === 0 && to > 0);
    element.toggleAttribute('data-viewed', isRowViewed(block));

    if (drawn) {
      markDrawnPage(item, drawn, from, to);
    }
  };

  const markChange = (items: Iterable<Mounted>, stop = currentStop()) => {
    const next = stop && stopAfter(stop);

    for (const item of items) {
      // Unchanged code that the reader opened is part of no change.
      if (item.block.page >= 0 && item.block.gap === undefined) {
        markItem(item, stop, next);
      }
    }
  };

  /** How far right the code of a version starts in the pages of a file. */
  const codeStart = (index: number, version: 'old' | 'new') => {
    const side = (version === 'old' ? '[data-deletions]' : '[data-additions]') + ' [data-line]';

    for (const { block, element } of mounted.values()) {
      const isCode = block.index === index && block.rows !== undefined;
      const drawn = isCode ? drawnPage(block.page) : undefined;

      if (!drawn) {
        continue;
      }

      const line = drawn.querySelector(side) ?? drawn.querySelector('[data-unified] [data-line]');

      if (line) {
        const edge = element.getBoundingClientRect().left + element.clientLeft;

        return line.getBoundingClientRect().left - edge;
      }
    }

    return undefined;
  };

  /** Continues the joining line of a comment past lines that are hidden. */
  const markGap = ({ index, gap = 0 }: Block, element: HTMLElement) => {
    const { hidden } = gaps.partsOf(index, gap);
    const pass = hidden && comments.passes(index, hiddenLines(hidden));

    element.toggleAttribute('data-passed', pass !== undefined);
    element.toggleAttribute('data-faint', pass?.isFaint === true);

    if (pass) {
      element.style.setProperty('--code-start', pixels(codeStart(index, pass.version) ?? 0));
    }
  };

  /** The drawn rows of rendered documents, by file. */
  const rowsByFile = (items: readonly Mounted[]) => {
    const drawn = items.filter(({ block }) => block.row !== undefined);

    return Map.groupBy(drawn, ({ block }) => block.index);
  };

  const markRows = (items: readonly Mounted[]) => {
    const unmarked = items.filter(({ commentMark }) => commentMark !== commentVersion);

    for (const [index, drawn] of rowsByFile(unmarked)) {
      const rows = documents.loaded.get(index)?.visible ?? [];
      const joined = comments.markRows(index, rows);

      for (const item of drawn) {
        const { row } = item.block;

        showRowMark(item.element, row && joined[rows.indexOf(row)]);
        item.commentMark = commentVersion;
      }
    }

    return unmarked.some(({ block }) => block.row !== undefined);
  };

  /** Continues the joining line of a comment past the hidden rows of a rendered document. */
  const markHiddenRows = ({ index }: Block, element: HTMLElement) => {
    if (!element.hasAttribute('data-passed')) {
      return;
    }

    const row = Array.from(mounted.values()).find(
      ({ block }) => block.index === index && isText(block),
    );

    const text = row?.element.querySelector('.rowText');

    if (text) {
      const edge = element.getBoundingClientRect().left + element.clientLeft;

      element.style.setProperty('--code-start', pixels(tieStart(text) - edge));
    }
  };

  /** Draws the joining lines of pages that do not show them as they are now. */
  const markComments = (items: readonly Mounted[]) => {
    let isChanged = markRows(items);

    for (const item of items) {
      const { block, element } = item;
      const drawn = block.rows === undefined ? undefined : drawnPage(block.page);

      if (drawn && item.commentMark !== commentVersion) {
        comments.paintPage({ index: block.index, root: drawn });
        item.commentMark = commentVersion;
        isChanged = true;
      }

      if (block.page >= 0 && isGap(block)) {
        markGap(block, element);
      } else if (block.row?.gap) {
        markHiddenRows(block, element);
      }
    }

    if (isChanged) {
      const drawn = Array.from(mounted.values());

      const pages = drawn.flatMap(({ block }) => {
        const page = block.rows === undefined ? undefined : drawnPage(block.page);

        return page ? [{ index: block.index, root: page }] : [];
      });

      const rows = drawn.flatMap(({ block: { index, row }, element }) => {
        const text = element.querySelector<HTMLElement>('.prose');

        return row && text ? [{ index, row, text }] : [];
      });

      comments.paintCharacters(pages, rows);
    }
  };

  /** Puts the cursor in a comment that was drawn again, or in a new one. */
  const focusComment = () => {
    const element = comments.restoreFocus();

    if (element) {
      // The new height counts from the next frame on.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          element.scrollIntoView({ block: 'nearest' });
        });
      });
    }
  };

  const annotateRows = (items: readonly Mounted[]) => {
    for (const [index, drawn] of rowsByFile(items)) {
      const notes = comments.notesInRows(index, documents.loaded.get(index)?.visible ?? []);

      for (const { block, element } of drawn) {
        showNotes(element, notes.get(block.row) ?? []);
      }
    }
  };

  const annotate = () => {
    annotateRows(Array.from(mounted.values()));

    for (const { block, slot } of mounted.values()) {
      if (slot?.fileDiff) {
        renderer.annotate(slot, notesOn(block, slot.fileDiff));
      }
    }
  };

  const placeComments = () => {
    comments.keepFocus(annotate);
    focusComment();
  };

  const selectedButton = markButton(() => {
    actions.pressSelected();
    // The button goes away with the focus, and copying needs it.
    node.focus({ preventScroll: true });
  });

  const selectedComment = commentButton(() => {
    actions.comment();
  });

  const selectedButtons = document.createElement('div');

  selectedButtons.className = 'partButtons';
  selectedButtons.append(selectedComment, selectedButton);

  const rowsOf = async (block: Block) =>
    readRows(renderer.diffOf(block, await cache.load(block.page)), drawing.layout);

  /** What a comment on some rows would be about: those in the first rendered document. */
  const aboutRows = (
    isPicked: (row: Row, index: number) => boolean,
    cut?: Cut,
  ): About | undefined => {
    const all = plan.blocks.filter(({ row, index }) => row !== undefined && isPicked(row, index));
    const [first] = all;
    const blocks = all.filter(({ index }) => index === first?.index);
    const last = blocks.at(-1);
    const rows = first && documents.loaded.get(first.index)?.visible;
    const covered = rows && coverRows(rows, new Set(blocks.flatMap(({ row }) => row ?? [])), cut);

    return last && covered && { index: last.index, covered, first: { block: first, row: 0 }, last };
  };

  const aboutSelectedRows = () => {
    const parts = selected();
    const text = parts.find((part) => part.kind === 'prose');

    return aboutRows((row, index) => {
      const passage = documents.loaded.get(index)?.passages.get(row);
      const isIn = text !== undefined && passage?.rows === text.rows;
      const hasText = isIn && passage.line >= text.first && passage.line <= text.last;

      return hasText || parts.some((part) => part.kind === 'blocks' && part.blocks.includes(row));
    }, text);
  };

  /** What a comment on the selected code would be about: its lines in the first file with code. */
  const aboutSelectedCode = async (): Promise<About | undefined> => {
    const parts = selected().filter((part) => part.kind === 'code');
    const pages = new Set(parts.flatMap((part) => part.pages));
    const drawn = plan.blocks.filter(({ page, rows }) => rows !== undefined && pages.has(page));
    const blocks = drawn.filter(({ index }) => index === drawn[0]?.index);
    const last = blocks.at(-1);

    const sources = await Promise.all(
      blocks.map(async (block) => ({ block, rows: await rowsOf(block) })),
    );

    const some = sources.flatMap(({ block, rows }) =>
      parts
        .filter((part) => part.pages.includes(block.page))
        .map((part) => ({
          block,
          rows,
          side: part.side,
          first: part.first.page === block.page ? part.first : undefined,
          last: part.last.page === block.page ? part.last : undefined,
        })),
    );

    const [start] = some;
    const covered = coverSelection(some satisfies SelectedPage[], last?.file.isQuiet === true);

    return start && last && covered
      ? {
          index: last.index,
          covered,
          first: { block: start.block, row: firstRow(start) },
          last,
        }
      : undefined;
  };

  /** A comment is about one file, so take the first one that is selected. */
  const aboutSelected = async (): Promise<About | undefined> => {
    const inRows = aboutSelectedRows();
    const inCode = await aboutSelectedCode();
    const isFirst = (inRows?.last.top ?? Infinity) < (inCode?.last.top ?? Infinity);

    return isFirst ? inRows : inCode;
  };

  /** Only the latest read of the selected lines may update the button. */
  let asked = 0;
  let selectedLines: PickedLines['first'] | undefined;

  /** Puts the buttons at the first selected line, or at the top of the screen when that is above it. */
  const placeSelected = () => {
    const first = selectedLines;

    if (!first) {
      return;
    }

    const item = mounted.get(key(first.block));
    // The text of a document wraps, and its lines are as high as their style says.
    const line = item?.block.row && firstLineIn(item.element);
    const depth = line?.top ?? depthOf(first);
    const height = line?.height ?? rowHeight();
    const middle = item?.top === undefined ? undefined : item.top + depth + height / 2;
    const isAbove = first.block.top < scrollPosition();

    // What is far below is not drawn, and has no place yet.
    selectedButtons.hidden = middle === undefined && !isAbove;
    selectedButtons.style.setProperty('--middle', pixels(middle ?? 0));
    selectedButtons.style.setProperty('--screen-top', pixels(physicalScrollTop()));
  };

  const readSelected = async () => {
    const turn = ++asked;
    const now = selected();
    // Without a place for a comment, the lines can still be marked.
    const commented = aboutSelected().catch(() => undefined);
    const [found, about] = await Promise.all([marks.linesIn(now), commented]);

    return { found, about, isLatest: turn === asked && !signal.aborted };
  };

  const showPicked = (found?: PickedLines, about?: About) => {
    const isViewed = found !== undefined && marks.isViewed(found.picked);
    const changed = isViewed ? 'viewed' : 'some';
    const viewing = found ? changed : 'none';
    const menu = selectionIndex({ marked: viewing, commentable: about !== undefined });

    // The selection can start above the first line that changed.
    selectedLines = about?.first ?? found?.first;
    node.dataset.menuIndex = String(menu);

    selectedButton.hidden = !found;
    selectedComment.hidden = !about;

    if (!selectedLines) {
      selectedButtons.remove();

      return;
    }

    showMark(selectedButton, isViewed);
    canvas.append(selectedButtons);
    placeSelected();
  };

  const showSelected = () => {
    const turn = asked + 1;

    readSelected()
      .then(({ found, about, isLatest }) => {
        if (isLatest) {
          showPicked(found, about);
        }
      })
      .catch(() => {
        if (turn === asked) {
          showPicked();
        }
      });
  };

  const lineAtTop = (): typeof held => {
    const scroll = scrollPosition();
    const block = plan.blocks[locate(plan.blocks, scroll)];

    // A row of hidden lines names the page beside it, which can be further down.
    if (!block || isGap(block)) {
      return undefined;
    }

    const drawn = drawnPage(block.page);
    const line = drawn && lineBelow(drawn, block.page, node.getBoundingClientRect().top);

    return line && { ...line, index: block.index, scroll };
  };

  /**
   * What decides where long lines wrap: the room for text, and how wide the text is, which changes
   * when a font loads late. A part of a pixel can move a word to the next row, so whole pixels are
   * not enough.
   */
  const measureWidth = () =>
    [ruler.card, ruler.columns].map((part) => part.getBoundingClientRect().width).join(' ');

  let width = measureWidth();
  let noting: ReturnType<typeof setTimeout> | undefined;

  const isOnScreen = (element: Element) => {
    const { top, bottom } = node.getBoundingClientRect();
    const box = element.getBoundingClientRect();

    return box.bottom > top + 1 && box.top < bottom - 1;
  };

  /** Whether the code on screen is drawn, and the plan knows how tall it is. */
  const isDrawn = () =>
    Array.from(mounted.values()).every(({ element, failed: isBroken }) => {
      const planned = element.dataset.height;

      if (isBroken === true || planned === undefined || !isOnScreen(element)) {
        return true;
      }

      const { height } = element.getBoundingClientRect();

      return !isReserved(element) && Math.abs(height - Number(planned)) < 1;
    });

  /**
   * Holds the line at the top. A new width has already moved the text by the time anything can ask
   * where it was.
   */
  const noteLine = () => {
    clearTimeout(noting);

    // Run on the next turn while focus or a pinned row waits; otherwise wait until scroll settles.
    const delay = followed !== undefined || pinned !== undefined ? 0 : noteDelay;

    noting = setTimeout(() => {
      if (measureWidth() === width) {
        actions.followFocus();

        const line = checkHeld() ?? lineAtTop();
        const hasPinned = pinned !== undefined && pinned.scroll === scrollPosition();
        const isPinned = hasPinned && !(line && isDrawn());

        // A line survives a new width, which a block that it is in does not.
        pinned = isPinned ? pinned : undefined;
        held = isPinned ? undefined : line;
      } else {
        actions.followWidth();
      }
    }, delay);
  };

  const recordHeight = (element: HTMLElement, height: number): boolean => {
    if (height <= 0 || height === Number(element.dataset.height)) {
      return false;
    }

    element.dataset.height = String(height);
    const row = rowNodes.get(element);

    if (row) {
      documents.measured.set(row, height);
    } else {
      heights.set(Number(element.dataset.page), height);
    }

    return true;
  };

  /** Drops the heights of what is off screen, because its text now wraps or looks different. */
  const forgetHeights = () => {
    heights.clear();
    documents.measured = new WeakMap();
    documents.estimates.clear();

    for (const item of mounted.values()) {
      const { element } = item;

      item.stopDepths = undefined;

      if (element.dataset.height === undefined) {
        continue;
      }

      delete element.dataset.height;

      // Until it is drawn, a page keeps the height reserved for it at the old width. A page that
      // cannot load keeps it too.
      if (!isReserved(element)) {
        recordHeight(element, element.getBoundingClientRect().height);
      }
    }
  };

  const keepPosition = (block: Block, delta: number) => {
    const isPinned = pinned?.key === key(block);
    // A pinned block can be in a file further down, whose start is on screen.
    const isBelowTop = isPinned && block.index !== current;
    const isFree = block.page < 0 || isBelowTop;
    const start = isFree ? 0 : startOf(block.index);
    const line = checkHeld();
    const top = Math.max(start, block.top + delta);

    // Avoid writing scrollTop when the anchor did not move; writing it cancels compositor smooth scroll.
    if (Math.abs(top - scrollPosition()) >= subpixel) {
      seek(top);
    }

    if (pinned && isPinned) {
      pinned.scroll = scrollPosition();
    }

    if (line) {
      line.scroll = scrollPosition();
    }
  };

  // Holds the content still after a new layout, or moves a picked file as near the top as it can be.
  const holdPosition = (anchor: Block | undefined, delta: number): boolean => {
    if (chosen?.settling === true) {
      seek(chosenTop(chosen.index));

      return true;
    }

    const retained = anchor && plan.blocks.find((block) => key(block) === key(anchor));

    if (retained) {
      keepPosition(retained, delta);
    }

    return retained !== undefined;
  };

  /** Puts a block at a distance below the top of the screen, and keeps it there. */
  const pin = (id: ReturnType<typeof key>, distance: number): boolean => {
    const block = plan.blocks.find((other) => key(other) === id);

    if (block) {
      held = undefined;
      pinned = { key: id, scroll: 0 };
      keepPosition(block, -distance);
    }

    return block !== undefined;
  };

  /** Remembers what is on screen, to hold it once other lines are open. */
  const holdView = () => {
    const seen = { top: scrollPosition(), height: node.clientHeight };
    const find = keptView(plan.blocks, seen, (index) => documents.loaded.get(index)?.rows);

    return () => {
      const kept = find(plan.blocks);

      return kept !== undefined && pin(key(kept.block), kept.distance);
    };
  };

  const positionHeader = (block: Block, item: Mounted) => {
    item.element.toggleAttribute('data-closed', block.closed === true);
    item.element.toggleAttribute('data-joins-previous', block.joinsPrevious === true);
    item.element.toggleAttribute('data-joins-next', block.joinsNext === true);

    const expanded = !collapsed.has(block.index);

    if (item.expanded === expanded) {
      return;
    }

    item.headerButton ??= item.element.querySelector('button') ?? undefined;
    const button = item.headerButton;
    const action = expanded ? 'Collapse file' : 'Expand file';

    if (button) {
      item.expanded = expanded;
      button.setAttribute('aria-expanded', String(expanded));
      setTip(button, action, block.file.path);
    }
  };

  const position = (block: Block, item: Mounted, shift: number) => {
    const { element } = item;

    item.block = block;
    const targetTop = block.top - shift;

    if (item.top !== targetTop) {
      item.top = targetTop;
      element.style.top = targetTop + 'px';
    }

    if (block.page < 0) {
      positionHeader(block, item);

      return;
    }

    // A new width can change the plan before the page is drawn, or when it cannot load.
    if (block.row === undefined && isReserved(element)) {
      element.style.height = block.height + 'px';
    }

    const groupStart = block.groupStart === true;

    if (item.groupStart !== groupStart) {
      item.groupStart = groupStart;
      element.classList.toggle('groupStart', groupStart);
    }

    const codeContinuation = block.codeContinuation === true;

    if (item.codeContinuation !== codeContinuation) {
      item.codeContinuation = codeContinuation;
      element.classList.toggle('codeContinuation', codeContinuation);
    }

    const cardEnd = block.cardEnd === true;

    if (item.cardEnd !== cardEnd) {
      item.cardEnd = cardEnd;
      element.classList.toggle('cardEnd', cardEnd);
    }
  };

  const evict = (needed: Set<Block>) => {
    if (documents.loaded.size > cacheSize) {
      let evicted = false;
      const inView = new Set(Array.from(needed, (block) => block.index));

      for (const [index, document] of documents.loaded) {
        if (documents.loaded.size <= cacheSize) {
          break;
        }

        if (!inView.has(index)) {
          forget(document);
          documents.loaded.delete(index);
          reportShown([index]);
          evicted = true;
        }
      }

      if (evicted) {
        plan = makePlan();
        resize(true);
      }
    }
  };

  /** Whether an older version is still on screen in its place, or a newer one takes over. */
  const isHeldBack = () => 'waiting' in root.dataset || 'leaving' in root.dataset;

  /** The current file, until this version is on screen. On the way there, others are for a moment. */
  let unreported: number | undefined;

  const reportActive = (next: number) => {
    if (isHeldBack()) {
      unreported = next;
    } else if (reported !== next) {
      reported = next;
      report.active(reported);
    }
  };

  /** The files on screen at the end of the diff, which has no room to bring each of them to the top. */
  let seenAtEnd: { readonly files: readonly number[]; readonly top: number } | undefined;

  /** Reports them once the reader moves on, as with a file at the top. */
  const reportEnd = (top: number) => {
    if (isHeldBack()) {
      return;
    }

    if (maximum > 0 && top >= maximum - 1) {
      const onScreen = plan.headers.filter((header) => header.top >= top);

      seenAtEnd = { files: onScreen.map(({ index }) => index), top };
    } else if (seenAtEnd && top < seenAtEnd.top - 1) {
      // Opening a file moves the end away too, but not the reader.
      report.passedEnd(seenAtEnd.files);
      seenAtEnd = undefined;
    }
  };

  const reportChange = () => {
    const stop = chosenStop();
    const shown = currentStop();

    // A page drawn later marks itself.
    if (shown?.block !== marked?.block || shown?.row !== marked?.row) {
      marked = shown;
      markChange(mounted.values(), shown);
    } else if (fresh.length > 0) {
      markChange(fresh, shown);
    }

    fresh = [];

    if (stop && !isPending(stop) && announced !== chosen) {
      announced = chosen;
      report.reached(stop.block.index, stop.removed ?? stop.line, stop.removed !== undefined);
    }
  };

  const restoreFocus = (index: number, focused: Element | null) => {
    if (focused) {
      const mode = focused.getAttribute('value');
      const own = ['.fileHeader', '.checkbox > input'].find((name) => focused.matches(name));
      const other = mode === null ? '[aria-pressed=true]' : `button[value="${CSS.escape(mode)}"]`;
      const selector = own ?? other;

      mounted
        .get(-1 - index)
        ?.element.querySelector<HTMLElement>(selector)
        ?.focus({ preventScroll: true });
    }
  };

  const refreshHeader = (index: number) => {
    reportShown([index]);
    const item = mounted.get(-1 - index);

    if (!item) {
      return;
    }

    const focused = item.element.querySelector(':focus');

    item.element.replaceChildren();
    item.headerButton = undefined;
    item.expanded = undefined;
    attachHeader(item.block, item.element, headerState(index));
    positionHeader(item.block, item);
    restoreFocus(index, focused);
  };

  const promotePrefetchedBelow = (top: number, viewportHeight: number): boolean => {
    if (!prefetcher.hasPrefetchedDocs() || plan.blocks.length === 0) {
      return false;
    }

    const bottom = top + viewportHeight;
    const first = locate(plan.blocks, bottom);
    const last = Math.min(plan.blocks.length - 1, locate(plan.blocks, bottom + overscan.ahead));
    const promoted: number[] = [];

    for (let index = first; index <= last; index++) {
      const block = plan.blocks[index];

      if (block?.loading !== true || block.top < bottom) {
        continue;
      }

      const view = prefetcher.takeDoc(block.index);

      if (view) {
        documents.loaded.set(block.index, view);
        openKeptRows(block.index, view);
        promoted.push(block.index);
      }
    }

    if (promoted.length === 0) {
      return false;
    }

    const previousScale = scale;

    plan = makePlan();
    resize(true);

    if (previousScale !== scale) {
      seek(top);
    }

    for (const index of promoted) {
      refreshHeader(index);
    }

    return true;
  };

  const dockHeader = (block: Block) => {
    const heading = mounted.get(key(block))?.element;

    if (heading && heading.parentElement !== dock) {
      const previous = dock.firstElementChild;
      const focused = document.activeElement;
      const incoming = focused instanceof HTMLElement && heading.contains(focused);

      if (previous) {
        if (previous.contains(focused)) {
          node.focus({ preventScroll: true });
        }

        canvas.append(previous);
      }

      dock.append(heading);

      if (incoming) {
        focused.focus({ preventScroll: true });
      }
    }
  };

  const isBlockReady = (block: Block): boolean => {
    if (block.rows === undefined || mounted.has(key(block))) {
      return true;
    }

    return renderer.hasRendered(block.page) || cache.peek(block.page) !== undefined;
  };

  /** Where the comment being written was last, for when its page is drawn again. */
  let heldPage: { readonly id: string; readonly page: ReturnType<typeof key> } | undefined;

  /** The row of a rendered document that a comment is under. */
  const rowOf = (comment: Covered & { readonly index: number }) => {
    const rows = documents.loaded.get(comment.index)?.visible ?? [];
    const place = placeInRows(rows, comment);
    const row = place && rows[place.at];

    return row && plan.blocks.find((block) => block.row === row);
  };

  /** The page of the comment being written, which stays so that no letter runs a hotkey. */
  const heldBlock = (): Block | undefined => {
    const comment = comments.editing();

    const item = Array.from(mounted.values()).find(({ element }) =>
      element.contains(document.activeElement),
    );

    if (!comment) {
      heldPage = undefined;

      return undefined;
    }

    if (item) {
      heldPage = { id: comment.id, page: key(item.block) };
    }

    const { id, index, under } = comment;

    if (documents.rendered.has(index)) {
      return rowOf(comment);
    }

    const file = files[index];
    const page = heldPage?.id === id ? heldPage.page : undefined;
    const line = { side: under === 'old' ? 'left' : 'right', number: lastLine(comment) } as const;
    // Another layout has other pages.
    const moved = page === undefined ? undefined : file && pageWith(file, line, drawing.layout);

    return (
      plan.blocks.find((block) => key(block) === page) ??
      plan.blocks.find((block) => key(block) === moved)
    );
  };

  const collectNeeded = (visible: Block, top: number, viewportHeight: number): Set<Block> => {
    const viewSpec = { top, height: viewportHeight, direction: scrollDirection };
    const immediate = windowBlocks(plan.blocks, viewSpec, immediateOverscan);
    const wide = windowBlocks(plan.blocks, viewSpec, overscan);
    const needed = new Set<Block>([visible]);
    let first = immediate.first;
    let last = immediate.last;

    const canDraw = (index: number) => {
      const block = plan.blocks[index];

      return block !== undefined && isBlockReady(block);
    };

    // Stops at the first page that is not read, so what is drawn has no holes.
    while (first > wide.first && canDraw(first - 1)) {
      first--;
    }

    while (last < wide.last && canDraw(last + 1)) {
      last++;
    }

    const inUse = heldBlock();
    const isAbove = inUse !== undefined && inUse.top < (plan.blocks[first]?.top ?? 0);

    // Its place in the list says where it goes, so what is held above comes first.
    if (isAbove) {
      needed.add(inUse);
    }

    for (const block of plan.blocks.slice(first, last + 1)) {
      needed.add(block);
    }

    if (inUse) {
      needed.add(inUse);
    }

    return needed;
  };

  const putBefore = (element: HTMLElement, cursor: Element | null) => {
    const above = cursor?.previousElementSibling ?? null;

    if (!element.contains(document.activeElement)) {
      canvas.insertBefore(element, cursor);

      return;
    }

    // Moving it would take the focus out of it, so move what is before it.
    while (element.previousElementSibling && element.previousElementSibling !== above) {
      canvas.append(element.previousElementSibling);
    }
  };

  const syncDom = (needed: Set<Block>, visible: Block, shift: number) => {
    const added: Mounted[] = [];
    let cursor: Element | null = null;

    for (const block of needed) {
      const id = key(block);
      const isNew = !mounted.has(id);

      if (isNew) {
        const insertAt = block === visible ? null : cursor;

        attach(block, insertAt);
      }

      const item = mounted.get(id);

      if (!item) {
        continue;
      }

      if (isNew) {
        added.push(item);
      }

      position(block, item, shift);

      if (block === visible) {
        dockHeader(visible);
        cursor = canvas.firstElementChild;
      } else {
        if (!isNew && item.element !== cursor) {
          putBefore(item.element, cursor);
        }

        cursor = item.element.nextElementSibling;
      }
    }

    annotateRows(added);
  };

  /**
   * Chromium scrolls before the pages are drawn. The stage spans the drawn pages and sticks at
   * their ends, so a fast scroll stops at the last page instead of showing an empty pane.
   */
  const placeStage = (
    blocks: readonly Block[],
    view: { top: number; height: number },
    shift: number,
  ) => {
    let first = view.top;
    let last = view.top + view.height;

    for (const block of blocks) {
      first = Math.min(first, block.top);
      last = Math.max(last, block.top + block.height);
    }

    const start = Math.max(0, first - shift);
    const height = last - shift - start;
    const inset = pixels(Math.min(0, view.height - height));

    spacer.style.height = pixels(start);
    stage.style.height = pixels(height);
    stage.style.top = inset;
    stage.style.bottom = inset;
    canvas.style.top = pixels(-start);
  };

  /** What the stage shows, until the pages of a new place are read. */
  let staged = { keys: new Set<ReturnType<typeof key>>(), plan, shift: 0 };
  let swap: { readonly unread: () => boolean; readonly show: () => void } | undefined;
  let swapTimer: ReturnType<typeof setTimeout> | undefined;
  let isBehind = false;
  /** The files whose old version is read, but not shown yet. */
  const learned = new Set<number>();
  let learnFrame: number | undefined;
  let isScrolling = false;

  const cancelSwap = () => {
    clearTimeout(swapTimer);
    swapTimer = undefined;
    swap = undefined;
    isBehind = false;

    if (learned.size > 0) {
      learnFrame ??= requestAnimationFrame(actions.showLearned);
    }
  };

  const isPageUnread = (block: Block): boolean => {
    const item = mounted.get(key(block));

    if (item) {
      return item.loading === true;
    }

    return !renderer.hasRendered(block.page) && cache.peek(block.page) === undefined;
  };

  /** Says whether code in view, or what its hidden lines say, is still being read. */
  const unreadIn = (needed: ReadonlySet<Block>, top: number, height: number): (() => boolean) => {
    const inView = Array.from(needed).filter(
      (block) => block.top < top + height && block.top + block.height > top,
    );

    const code = inView.filter(({ rows }) => rows !== undefined);
    const partial = inView.filter(({ rows, gap }) => rows !== undefined || gap !== undefined);

    return () => code.some(isPageUnread) || partial.some(({ index }) => gaps.isAsking(index));
  };

  const canKeepStage = (keys: ReadonlySet<ReturnType<typeof key>>, shift: number): boolean => {
    const isScroll = isScrolling || swap !== undefined;

    if (!isScroll || staged.keys.size === 0) {
      return false;
    }

    // Pages that stay but get another place would move on the stage before it does.
    const isStill = staged.plan === plan && staged.shift === shift;

    return isStill || !Array.from(keys).some((id) => staged.keys.has(id));
  };

  const showSwap = () => {
    const show = swap?.show;
    const wasBehind = isBehind;

    cancelSwap();
    show?.();
    actions.showLearned();

    if (wasBehind) {
      actions.scrolled();
    }
  };

  const finishSwap = () => {
    if (swap?.unread() === false) {
      showSwap();
    }
  };

  /** Draws the needed pages. A fast scroll keeps the last code in view until they are read. */
  const drawPages = (
    needed: Set<Block>,
    visible: Block,
    view: { top: number; height: number },
    shift: number,
  ) => {
    const keys = new Set(Array.from(needed, key));
    const unread = unreadIn(needed, view.top, view.height);

    const show = () => {
      prune(keys);

      // The header of the file in view is in the dock, and its place can be far above.
      const inUse = heldBlock();

      const inCanvas = Array.from(needed).filter((block) => {
        const isFar = block === inUse && !isNear(block, view);

        return block !== visible && !isFar;
      });

      placeStage(inCanvas, view, shift);
      staged = { keys, plan, shift };
    };

    if (unread() && canKeepStage(keys, shift)) {
      prune(new Set([...staged.keys, ...keys]));
      swap = { unread, show };

      // A slower read shows that it loads.
      swapTimer ??= setTimeout(showSwap, holdLimit);

      syncDom(needed, visible, shift);

      return;
    }

    cancelSwap();
    prune(keys);
    syncDom(needed, visible, shift);
    show();
  };

  /** Measures once after a draw, because each read during it would lay out the pages again. */
  const placeAfterDraw = () => {
    const items = Array.from(unmeasured).filter((item) => mounted.get(key(item.block)) === item);

    unmeasured.clear();

    if (items.length > 0) {
      measureStops(items);
      reportChange();
    }

    placeSelected();
  };

  const drawVisible = (docked: Block, top: number, physicalTop: number, currentHeight: number) => {
    activeView = { top, physicalTop, height: currentHeight };

    try {
      const drawnFor = plan;
      let visible = docked;
      let needed = collectNeeded(visible, top, currentHeight);
      const shift = top - physicalTop;

      prefetcher.update(top, currentHeight, scrollDirection);
      evict(needed);

      // Dropping a preview makes a new plan, and changes are found by the blocks of that plan.
      if (plan !== drawnFor) {
        visible = dockedHeader(plan.headers, top) ?? docked;
        needed = collectNeeded(visible, top, currentHeight);
      }

      dock.toggleAttribute('data-scrolled', top > fileStart(visible));

      const near = Array.from(needed).filter(
        ({ rows, gap }) => rows !== undefined || gap !== undefined,
      );

      followGaps(new Set(near.map(({ index }) => index)));
      drawPages(needed, visible, { top, height: currentHeight }, shift);

      for (const item of pendingRepaint) {
        fresh.push(item);
      }

      pendingRepaint.clear();

      if (commentedPlan !== plan) {
        commentedPlan = plan;
        placeComments();
      }

      current = visible.index;
      reportChange();
      reportActive(chosen?.index ?? current);
      reportEnd(top);
      paint();
      markComments(Array.from(mounted.values()));

      prefetcher.schedule();

      noteLine();
    } finally {
      activeView = undefined;
    }

    placeAfterDraw();
    focusComment();
  };

  const updateScroll = (top: number) => {
    if (top !== lastScrollTop) {
      scrollDirection = top > lastScrollTop ? 1 : -1;
      lastScrollTop = top;
    }

    if (held !== undefined && held.scroll !== top) {
      held = undefined;
    }
  };

  let commentedPlan: typeof plan | undefined;

  const draw = () => {
    checkChosen();

    const previousScale = scale;
    const previousTop = scrollPosition();

    resize(needsResize);
    needsResize = false;

    if (previousScale !== scale) {
      seek(previousTop);
    }

    let physicalTop = node.scrollTop;
    const currentHeight = node.clientHeight;
    let top = landing.read(physicalTop, scale, maximum);
    const unchangedView = top === lastDrawnTop && currentHeight === lastDrawnHeight;

    if (unchangedView && plan === lastDrawnPlan && !prefetcher.hasPrefetchedDocs()) {
      return;
    }

    updateScroll(top);

    if (promotePrefetchedBelow(top, currentHeight)) {
      physicalTop = node.scrollTop;
      top = landing.read(physicalTop, scale, maximum);
    }

    const visible = dockedHeader(plan.headers, top);

    lastDrawnTop = top;
    lastDrawnPhysicalTop = physicalTop;
    lastDrawnHeight = currentHeight;
    lastDrawnPlan = plan;

    if (visible === undefined) {
      cancelSwap();
      prune(new Set());
      current = -1;
      reported = -1;

      return;
    }

    drawVisible(visible, top, physicalTop, currentHeight);
  };

  const forgetHidden = () => {
    for (const [index, document] of documents.loaded) {
      if (!plan.starts.has(index) || collapsed.has(index)) {
        forget(document);
      }
    }
  };

  // Keeps the selection unless the pages now shown no longer hold all of it.
  const showFiles = () => {
    const { pages } = plan;

    plan = makePlan();
    retain(pages, plan.pages);

    if (held && !plan.pages.includes(held.place.page)) {
      held = undefined;
    }

    forgetHidden();
    resize(true);
  };

  const rebuild = (anchor: number, delta: number) => {
    cancelSwap();
    showFiles();
    seek(startOf(anchor) + delta);

    draw();
  };

  const anchorAtTop = () => {
    if (pinned && pinned.scroll === scrollPosition()) {
      const match = plan.blocks.find((block) => key(block) === pinned?.key);

      if (match) {
        return match;
      }
    }

    pinned = undefined;
    const first = locate(plan.blocks, scrollPosition());
    const top = plan.blocks[first];

    if (!top?.row?.gap) {
      return top;
    }

    return plan.blocks[first + 1] ?? plan.blocks[first - 1];
  };

  /** Whether an action has to wait until the page at the top is drawn. */
  const waitForTop = (action: () => void, file?: number): boolean => {
    draw();

    const block = plan.blocks[locate(plan.blocks, scrollPosition())];

    if (block?.rows === undefined || (file ?? block.index) !== block.index) {
      return false;
    }

    const late = mounted.get(block.page)?.loading === true;

    if (late) {
      waiting.push(action);
    }

    return late;
  };

  // A line can be past the height planned for its page, where another page would show.
  const measurePage = (element: HTMLElement) => {
    if (recordHeight(element, element.getBoundingClientRect().height)) {
      plan = makePlan();
      resize(true);
    }
  };

  const panToMatch = () => {
    const place = matchPlace();
    const item = place && mounted.get(key(place.block));
    const range = item && matches.rangeIn(item.element);

    if (chosen?.match === 'found' && range) {
      chosen.match = 'panned';
      panTo(range);
    }
  };

  /** Moves the chosen change or match back once its page is drawn. */
  const settleChange = (index: number) => {
    const block = matchPlace()?.block ?? chosenStop()?.block;
    const element = block && mounted.get(key(block))?.element;

    if (element && drawnPage(block.page)) {
      measurePage(element);
    }

    const top = chosenTop(index);

    if (plan !== lastDrawnPlan || Math.abs(top - scrollPosition()) >= 1) {
      seek(top);
      draw();
    }

    panToMatch();
  };

  /** Moves the held line back once its page is drawn, because until then its place is a guess. */
  const restoreLine = () => {
    const line = checkHeld();
    const drawn = line && drawnPage(line.place.page);
    const element = line && mounted.get(line.place.page)?.element;

    if (!drawn || !element) {
      return;
    }

    measurePage(element);

    const page = plan.blocks.find((block) => key(block) === line.place.page);
    const distance = distanceTo(drawn, line, element.getBoundingClientRect().top);

    if (!page || distance === undefined) {
      return;
    }

    const top = page.top + distance;

    if (plan === lastDrawnPlan && Math.abs(top - scrollPosition()) < 1) {
      return;
    }

    seek(top);
    line.scroll = scrollPosition();
    draw();
  };

  const settleLine = () => {
    checkChosen();

    // A pick that is still finding its place comes before the row at the top.
    if (chosen?.settling !== true) {
      restoreLine();
    } else if (chosen.change !== undefined || chosen.match) {
      settleChange(chosen.index);
    }
  };

  const seekLine = (
    line: NonNullable<typeof held>,
    place = line.place,
    start = line.top,
  ): boolean => {
    const target = plan.blocks.find(({ page, rows }) => rows !== undefined && page === place.page);

    if (!target) {
      return false;
    }

    seek(target.top + place.line * rowHeight() - start);
    held = { ...line, place, scroll: scrollPosition() };

    return true;
  };

  const seekDrawn = (line: NonNullable<typeof held>) => {
    const file = files[line.index];

    return file !== undefined && seekLine(line, placeIn(file, line.place, drawing.layout));
  };

  const returnTo = (anchor: Block | undefined, delta: number) => {
    // A page that could not load has no line to find, and the other layout can lack the page.
    if (!holdPosition(anchor, delta) && anchor) {
      seek(startOf(anchor.index));
    }
  };

  const changedWidth = afterResize(globalThis.window, signal, () => {
    actions.arrangeCode();
  });

  const arrangeLater = () => {
    // The window or sidebar can be changing size again by the time the page is drawn.
    if (choice.layout === 'automatic') {
      changedWidth();
    } else {
      actions.arrangeCode();
    }
  };

  /** Finds the change jumped to among the stops of the layout now drawn. */
  const keepChange = (stop: Stop | undefined) => {
    // The lines are drawn anew, so a long one has to be panned again.
    if (chosen?.match) {
      chosen.match = 'found';
    }

    if (chosen && stop?.block.rows !== undefined && stop.block.file.unified) {
      chosen.line ??= stop.line;
      chosen.change = stopIn(stop.block.file, chosen.line, drawing.layout);
    }
  };

  const lineToKeep = (textSize: number) => {
    const line = checkHeld() ?? lineAtTop();
    // As much of the row stays hidden, so that a smaller one does not go out of sight.
    const grown = lineHeight(textSize) / rowHeight();

    return line && { ...line, top: line.top * grown };
  };

  const redrawCode = () => {
    const next = wantedDrawing();

    if (isSame(next, drawing)) {
      return;
    }

    if (!checkHeld() && waitForTop(arrangeLater)) {
      return;
    }

    checkChosen();

    const line = lineToKeep(next.textSize);
    const anchor = anchorAtTop();
    const delta = scrollPosition() - (anchor?.top ?? 0);
    const kept = Array.from(mounted).filter(([, { block }]) => block.rows === undefined);

    const stop = chosenStop();

    prune(new Set(kept.map(([id]) => id)));
    const isRestyled = !isSameStyle(next, drawing);

    drawing = next;

    keepChange(stop);

    renderer.arrange(drawing);
    heights.clear();

    if (isRestyled) {
      dress(node, drawing);
      width = measureWidth();
      forgetHeights();
    }

    held = undefined;
    showFiles();

    if (chosen?.settling === true || !line || !seekDrawn(line)) {
      returnTo(anchor, delta);
    }

    draw();
    settleLine();
    report.layout(drawing.layout);
  };

  const arrangeCode = () => {
    comments.keepFocus(redrawCode);
    focusComment();
  };

  const invalidate = (index: number) => {
    const keep = new Set(mounted.keys());

    for (const [id, item] of mounted) {
      const row = rowNodes.get(item.element);

      if (row && documents.loaded.get(index)?.passages.has(row) === true) {
        keep.delete(id);
      }
    }

    keep.delete(-1 - index);
    prune(keep);
  };

  const refresh = (index: number, page?: number, hold: () => boolean = () => false) => {
    checkChosen();

    const anchor = anchorAtTop();
    const focused = mounted.get(-1 - index)?.element.querySelector(':focus') ?? null;
    const delta = scrollPosition() - (anchor?.top ?? 0);

    invalidate(index);
    showFiles();
    reportShown([index]);

    const target = plan.blocks.find((block) => {
      const changed = block.row ? block.row.changed : block.gap === undefined;

      if (!changed || block.index !== index || page === undefined) {
        return false;
      }

      return block.page === page || block.row?.editPages.includes(page - block.file.first) === true;
    });

    if (hold()) {
      // Holding already moved there.
    } else if (target) {
      seek(target.top);
    } else if (!holdPosition(anchor, delta) && current === index) {
      seek(startOf(index));
    }

    draw();

    restoreFocus(index, focused);
  };

  /** The page of a file that shows at the top, as another layout numbers it. */
  const pageAtTop = (index: number, target: Layout): number | undefined => {
    const top = locate(plan.blocks, scrollPosition());
    const first = plan.blocks[top];

    if (first?.index !== index || first.page < 0) {
      return undefined;
    }

    // A document has no pages for the lines that the reader opened, so take what comes after them.
    const block = plan.blocks
      .slice(top)
      .find((other) => other.gap === undefined || other.index !== index);

    if (block?.index !== index) {
      const { first: start, pages } = pagesIn(first.file, target);

      return start + pages.length - 1;
    }

    if (block !== first) {
      return placeIn(block.file, { page: block.page, side: 'right', line: 0 }, target).page;
    }

    const side = !block.row || block.row.block === 'del' ? 'left' : 'right';
    const place = lineAtTop()?.place ?? { page: block.page, side, line: 0 };

    return placeIn(block.file, place, target).page;
  };

  const switchMode = (index: number, rich: boolean) => {
    if (rich === documents.rendered.has(index)) {
      return;
    }

    const again = () => {
      switchMode(index, rich);
    };

    if (waitForTop(again, index)) {
      return;
    }

    const target = rich ? 'split' : drawing.layout;
    const destination = pageAtTop(index, target);

    if (rich) {
      failed.delete(index);
      documents.rendered.add(index);

      if (destination !== undefined && !documents.loaded.has(index)) {
        targets.set(index, destination);
      }
    } else {
      const view = documents.loaded.get(index);

      if (view) {
        forget(view);
      }

      documents.rendered.delete(index);
      targets.delete(index);
    }

    // A preview that cannot be drawn gives way to the source by itself.
    if (!failed.has(index)) {
      stopSettling();
      forgetChange(index);
    }

    refresh(index, destination);
  };

  /** Holds the code beside a gap while some of its lines open. */
  const holdBeside = (
    gap: Block,
    isUpward: boolean,
    opened: () => ReturnType<typeof key> | undefined,
  ) => {
    const scroll = scrollPosition();
    const next = plan.blocks[plan.blocks.findIndex(({ top }) => top === gap.top) + 1];

    return () => {
      const id = isUpward ? next && key(next) : opened();
      const top = isUpward ? next?.top : gap.top;

      return id !== undefined && top !== undefined && pin(id, top - scroll);
    };
  };

  /** The gap that keeps the focus, until all code around it is drawn. */
  let followed: { readonly id: ReturnType<typeof key>; readonly from: From } | undefined;

  /** Moves the focus to what is left of a gap, and goes there with a reader without a pointer. */
  const focusGap = (id: ReturnType<typeof key>, from: From) => {
    const block = plan.blocks.find((other) => key(other) === id);
    const above = block ? block.top - scrollPosition() : 0;
    const isSeen = above >= 0 && above + (block?.height ?? 0) <= node.clientHeight;

    if (!isSeen && !isPointing() && pin(id, node.clientHeight / 2)) {
      draw();
    }

    buttonOf(mounted.get(id)?.element, from)?.focus({ preventScroll: true });
  };

  /** Long lines can push a gap away once they are drawn, so the focus goes after it. */
  const followFocus = () => {
    const isStill = pinned !== undefined && pinned.scroll === scrollPosition();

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

  const keepFocus = (id: ReturnType<typeof key>, from: From) => {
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

    stopSettling();
    reveal(view, first, last);
    expansions.set(index, view.expanded);
    refresh(index, undefined, hold);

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
        fillGap(item);
      }
    }
  };

  const redrawGaps = (index: number, hold: () => boolean) => {
    showFiles();

    if (!hold()) {
      seek(startOf(index));
    }

    draw();
    drawGaps(index);
    refreshHeader(index);
  };

  const openGap = (index: number, gap: number, from: From) => {
    const block = plan.blocks.find(
      (other) => other.index === index && other.gap === gap && isGap(other),
    );

    if (!block) {
      return;
    }

    checkChosen();
    stopSettling();

    const { above } = gaps.partsOf(index, gap);
    const opened = () => gaps.partsOf(index, gap).above[above.length]?.page;
    const isUpward = opensUpward(from, gap === 0);
    const hold = holdBeside(block, isUpward, opened);
    const hadFocus = mounted.get(key(block))?.element.contains(document.activeElement) === true;

    gaps.open(index, gap, from);
    redrawGaps(index, hold);

    // The end of what opened is beside the code that stayed, and the rest can be far above.
    const page = isUpward ? gaps.partsOf(index, gap).above.at(-1)?.page : opened();
    const code = page === undefined ? undefined : mounted.get(page)?.element;

    if (hadFocus && !gaps.partsOf(index, gap).hidden && code) {
      code.tabIndex = -1;
      code.focus({ preventScroll: true });
    } else if (hadFocus) {
      keepFocus(key(block), from);
    }
  };

  const holdLine = (line: typeof held) => {
    // A shorter review can end above the place of the line.
    if (line && chosen?.settling !== true) {
      line.scroll = scrollPosition();
      held = line;
    }
  };

  const firstLineOf = (block: Block | undefined): typeof held => {
    const drawn = block?.rows === undefined ? undefined : drawnPage(block.page);

    if (!block || !drawn) {
      return undefined;
    }

    const line = lineBelow(drawn, block.page, node.getBoundingClientRect().top);

    return line && { ...line, index: block.index, scroll: scrollPosition() };
  };

  const stretchesOf = (index: number) => stretchesIn(plan.blocks, index, drawing.layout, gaps);

  /** What to hold when hidden lines are at the top: the code below, or else those lines. */
  const holdBelow = (stretches: ReturnType<typeof stretchesOf>) => {
    const top = plan.blocks[locate(plan.blocks, scrollPosition())];

    if (!top || !isGap(top)) {
      return undefined;
    }

    const place = stretches.findIndex(({ block }) => block === top);
    const { block = top, right } = codeFrom(stretches, place) ?? stretches[place] ?? {};

    return { block, number: right, distance: block.top - scrollPosition() };
  };

  /** Remembers the line at the top of a file, to find it again in the other diff of the file. */
  const holdNumber = (index: number, atTop: typeof held) => {
    const stretches = stretchesOf(index);
    const below = holdBelow(stretches);
    const line = atTop ?? firstLineOf(below?.block);
    const { side } = line?.place ?? { side: 'right' };
    const number = line ? numberOf(stretches, line.place) : below?.number;
    const distance = below?.distance ?? 0;
    const own = line ?? { offset: 0, top: distance, index, scroll: 0 };

    return () => {
      const found = blockWith(stretchesOf(index), side, number ?? 0);
      const target = found?.next ?? found?.block;

      if (!found || !target) {
        return false;
      }

      // Another line starts at its own first row.
      const offset = found.next ? 0 : own.offset;

      // Only the end of a file has no code after it.
      return isGap(target)
        ? below !== undefined && pin(key(target), distance)
        : seekLine({ ...own, offset, place: { page: target.page, side, line: found.line } });
    };
  };

  /** Keeps the change jumped to only when the other diff starts one at the same line. */
  const followChange = (stop: Stop) => {
    const { index } = stop.block;
    const stops = listStops();

    const place = stops.findIndex(
      ({ block, line, removed }) =>
        block.index === index && line === stop.line && removed === stop.removed,
    );

    delete chosen?.line;

    if (place === -1) {
      stopSettling();
      forgetChange(index);
    } else if (chosen) {
      chosen.change = place - firstStopIn(index);
    }
  };

  /** Whether a file has to change to its other diff. */
  const isTurning = (index: number) => {
    const file = files[index];

    return file?.quiet !== undefined && isHiding(index) !== (file.isQuiet === true);
  };

  const filesToTurn = () => Array.from(files.keys()).filter(isTurning);

  const turnFiles = (indices: ReadonlySet<number>) => {
    for (const index of indices) {
      const file = given[index];

      if (file) {
        // Until the diff says something, the page takes it to show what it did at first.
        if (!told.has(index)) {
          told.set(index, toldNow(index));
        }

        files[index] = entryOf(file, index);
        gaps.turn(index);
      }
    }
  };

  const refreshHeaders = () => {
    for (const { block } of Array.from(mounted.values())) {
      if (block.page < 0 && block.file.quiet) {
        refreshHeader(block.index);
      }
    }
  };

  /** Remembers the place of the reader. Says how to go back once some files are drawn anew. */
  const holdReader = (turned: ReadonlySet<number>) => {
    const line = checkHeld() ?? lineAtTop();
    const anchor = anchorAtTop();
    const delta = scrollPosition() - (anchor?.top ?? 0);
    const index = line?.index ?? anchor?.index ?? -1;
    const hold = holdNumber(index, line);
    const isHeader = anchor === undefined || anchor.page < 0;
    const isMoved = turned.has(index) && !isHeader;

    return () => {
      if (chosen?.settling === true || !isMoved) {
        returnTo(anchor, delta);
        holdLine(line);
      } else if (!hold()) {
        seek(startOf(index));
      }
    };
  };

  /** Draws the files whose whitespace changes now hide or show, and keeps the line at the top. */
  const arrangeWhitespace = () => {
    const turned = new Set(filesToTurn());

    if (turned.size === 0) {
      refreshHeaders();

      return;
    }

    const top = plan.blocks[locate(plan.blocks, scrollPosition())]?.index ?? -1;

    // Only the pages of the files that change are drawn anew.
    if (turned.has(top) && !checkHeld() && waitForTop(arrangeWhitespace)) {
      return;
    }

    checkChosen();

    // A match chosen while the top page loaded needs to be found again in the new diff.
    if (chosen?.match && turned.has(chosen.index)) {
      chosen.match = 'found';
      chosen.settling = true;
    }

    const goBack = holdReader(turned);
    const stop = chosenStop();

    clear();
    turnFiles(turned);
    followed = undefined;
    held = undefined;
    lost = undefined;
    showFiles();

    if (stop && turned.has(stop.block.index)) {
      followChange(stop);
    }

    goBack();
    draw();
    refreshHeaders();

    reportShown(turned);
    turned.forEach(drawGaps);

    settleLine();
    noteLine();
  };

  const setClosed = (indices: readonly number[], isClosed: (index: number) => boolean) => {
    for (const index of indices) {
      if (isClosed(index)) {
        collapsed.add(index);
      } else {
        collapsed.delete(index);
      }
    }

    report.closed([...collapsed]);
  };

  /** Opens a file that is now alone in the diff, because the page would be empty below its header. */
  const openAlone = (wasListed: readonly number[]) => {
    const only = listed.length === 1 ? listed[0] : undefined;
    const wasAlone = wasListed.length === 1 && wasListed[0] === only;

    if (only !== undefined && !wasAlone && collapsed.has(only)) {
      setClosed([only], () => false);
    }
  };

  const turnWhole = (index: number) => {
    const shown = shownOf(index);
    const view = documents.rendered.has(index) ? documents.loaded.get(index) : undefined;

    if (!shown) {
      return;
    }

    checkChosen();
    stopSettling();

    const hold = holdView();
    const isOpening = shown === 'part';

    if (isOpening && collapsed.has(index)) {
      setClosed([index], () => false);
    }

    if (view) {
      view.expanded.clear();
      const last = isOpening ? view.rows.length - 1 : -1;

      reveal(view, 0, last);
      expansions.set(index, view.expanded);
      refresh(index, undefined, hold);
    } else {
      const turn = isOpening ? gaps.openAll : gaps.closeAll;

      turn(index);
      redrawGaps(index, hold);
    }
  };

  /** Whether some of the header of a file is on screen, apart from the one at the top. */
  const isBelow = (index: number) => {
    const bottom = startOf(index) - scrollPosition();

    return bottom >= 0 && bottom - rowHeights.fileHeader < node.clientHeight;
  };

  /** The file whose header stays when files close or open, given which they are. */
  const keptAmong = (indices: readonly number[]) => {
    // The gap above a file goes when both files are closed, so the one at the top is no guide.
    const [only] = indices;
    const isAlone = indices.length === 1 && only !== undefined && isBelow(only);

    return isAlone ? only : current;
  };

  /** Closes or opens files, and keeps their headers where they are on screen. */
  const fold = (
    indices: readonly number[],
    isClosed: (index: number) => boolean,
    kept = keptAmong(indices),
  ) => {
    checkChosen();
    stopSettling();
    indices.forEach(forgetChange);
    setClosed(indices, isClosed);

    const offset = indices.includes(current) ? 0 : scrollPosition() - startOf(kept);
    // Without the gap below a closed file, the same offset can be in the next file.
    const furthest = collapsed.has(kept) ? rowHeights.fileHeader - 1 : offset;

    rebuild(kept, Math.min(offset, furthest));
  };

  const toggle = (index: number) => {
    fold([index], (other) => !collapsed.has(other));
  };

  const refreshStates = () => {
    for (const { block, element } of mounted.values()) {
      if (block.page < 0) {
        showViewed(element, headerState(block.index));
      }
    }
  };

  const sayStates = (next: { readonly newer: Newer; readonly updated: readonly number[] }) => {
    newer = new Map(next.newer.map(({ index, differs }) => [index, differs]));
    updated = new Set(next.updated);
    refreshStates();
  };

  /** Continues what waits for new marks. */
  let answer: (() => void) | undefined;

  const mark = (next: Viewed) => {
    const earlier = viewed;

    viewedVersion++;
    viewed = new Set(next.viewed);
    changedSince = sinceOf(next);
    marks.set(viewed, next.parts);
    queued = next.waiting;

    refreshStates();

    // A file that the reader opened or closed already stays as it is, also where it is scrolled.
    const turned = [...next.viewed, ...earlier].filter((index) => {
      const isViewed = viewed.has(index);

      return isViewed !== earlier.has(index) && isViewed !== collapsed.has(index);
    });

    if (turned.length > 0) {
      fold(turned, (index) => viewed.has(index));
    }

    markChange(mounted.values());
    showSelected();
    answer?.();
  };

  const recordHeights = (entries: readonly ResizeObserverEntry[]): boolean => {
    let changed = false;
    const resizedItems: Mounted[] = [];

    for (const { target, borderBoxSize } of entries) {
      const height = borderBoxSize[0]?.blockSize ?? target.getBoundingClientRect().height;

      if (target instanceof HTMLElement && target !== node && recordHeight(target, height)) {
        changed = true;
        const page = target.dataset.page;
        const item = page === undefined ? undefined : mounted.get(Number(page));

        if (item?.block.rows !== undefined) {
          resizedItems.push(item);
        }
      }
    }

    if (resizedItems.length > 0) {
      measureStops(resizedItems);
    }

    return changed;
  };

  const redraw = () => {
    if (!signal.aborted) {
      // Before the page is drawn anew, because its old place can now belong to another page.
      settleLine();
      draw();

      if (chosen?.settling === true || held?.scroll === lastDrawnTop) {
        settleLine();
      }

      noteLine();
    }
  };

  /** Adds what the old versions of files tell: their last gaps, and the names beside the others. */
  const learn = (indices: ReadonlySet<number>) => {
    const previous = plan;
    const previousScale = scale;
    const isInView = Array.from(mounted.values()).some(({ block }) => indices.has(block.index));

    checkChosen();

    const line = checkHeld();
    const anchor = anchorAtTop();
    const delta = scrollPosition() - (anchor?.top ?? 0);

    plan = makePlan();
    resize(true);

    const isMoved =
      anchor !== undefined && startOf(anchor.index) !== previous.starts.get(anchor.index);

    const isSettled = scale === previousScale && chosen?.settling !== true;

    if (!isInView && !isMoved && isSettled) {
      // Only what is further down moved, so the stage stays as it is. Changes are found by their
      // block, so the drawn pages take theirs from the new plan.
      for (const block of plan.blocks) {
        const item = mounted.get(key(block));

        if (item) {
          item.block = block;
        }
      }

      staged = { ...staged, plan };
      reportShown(Array.from(indices));

      return;
    }

    holdPosition(anchor, delta);
    holdLine(line);
    redraw();

    for (const index of indices) {
      drawGaps(index);
      refreshHeader(index);
    }
  };

  const showLearned = () => {
    if (learnFrame !== undefined) {
      cancelAnimationFrame(learnFrame);
      learnFrame = undefined;
    }

    // The pages that wait to be shown belong to the plan they were drawn for.
    if (swap || learned.size === 0 || signal.aborted) {
      return;
    }

    const indices = new Set(learned);

    learned.clear();
    learn(indices);
  };

  /** Shows what files tell together, because each time takes a new plan. */
  const noteLearned = (index: number) => {
    learned.add(index);
    learnFrame ??= requestAnimationFrame(showLearned);
    finishSwap();
  };

  const isChosenResized = () => chosen !== undefined && chosen.viewport !== node.clientHeight;

  const checkWidth = (): boolean => {
    const next = measureWidth();
    const changed = next !== width;

    if (changed) {
      width = next;
      forgetHeights();
    }

    return changed;
  };

  const adjust = (entries: readonly ResizeObserverEntry[]) => {
    checkChosen();

    const physicalTop = node.scrollTop;
    const currentHeight = node.clientHeight;
    const top = landing.read(physicalTop, scale, maximum);

    activeView = { top, physicalTop, height: currentHeight };

    let line: typeof held;
    let changed = false;

    try {
      line = checkHeld();
      const anchor = anchorAtTop();
      const rewrapped = checkWidth();

      changed = recordHeights(entries) || rewrapped || isChosenResized();

      if (changed && anchor) {
        const delta = top - anchor.top;

        plan = makePlan();
        resize(true);
        holdPosition(anchor, delta);
      } else {
        needsResize ||= entries.some(({ target }) => target === node);
      }

      holdLine(line);
    } finally {
      activeView = undefined;
    }

    // At once after a new height, so no frame shows the new place with the pages not yet moved.
    if (changed) {
      redraw();
    } else if (needsResize) {
      requestAnimationFrame(redraw);
    } else {
      noteLine();
    }
  };

  /**
   * Handles a new width. A scroll just before it has no line noted yet, so the held line moves along
   * until the text is in place.
   */
  const followWidth = (entries: readonly ResizeObserverEntry[] = []) => {
    const scroll = scrollPosition();
    const scrolledBy = held ? scroll - held.scroll : 0;

    if (held && scrolledBy !== 0) {
      held = { ...held, top: held.top - scrolledBy, scroll };
    }

    adjust(entries);

    if (scrolledBy !== 0) {
      held = lineAtTop();
    }
  };

  const isStartSeen = (index: number) => {
    const depth = startOf(index) - scrollPosition();

    return depth >= 0 && depth < node.clientHeight;
  };

  const pickedInView = () => (chosen && isStartSeen(chosen.index) ? chosen.index : undefined);

  /** The files above a picked one can go elsewhere, and take what is on screen with them. */
  const keepSeen = (seen: number | undefined) => {
    if (seen !== undefined && chosen?.index === seen && !isStartSeen(seen)) {
      seek(chosenTop(seen));
      lost = undefined;
    }
  };

  const placeAtTop = (): Place => {
    if (lost?.scroll === node.scrollTop) {
      return lost;
    }

    const anchor = anchorAtTop();

    return { anchor, delta: scrollPosition() - (anchor?.top ?? 0), order: listed };
  };

  /** The file to show in a place whose own file is left out: the next one, or else the last. */
  const nextListed = ({ anchor, order }: Place) => {
    if (!anchor) {
      return listed[0] ?? -1;
    }

    const isListed = new Set(listed);

    return (
      order.slice(order.indexOf(anchor.index)).find((index) => isListed.has(index)) ??
      listed.at(-1) ??
      -1
    );
  };

  const choose = (picked: { index: number; change?: Change; match?: 'found' }) => {
    cancelSwap();
    lastDrawnPlan = undefined;
    lost = undefined;
    chosen = { ...picked, settling: true, scroll: node.scrollTop, viewport: node.clientHeight };
    seek(chosenTop(picked.index));
    draw();
  };

  const visit = (index: number) => {
    // A pick can arrive together with a filter that leaves its file out.
    if (plan.starts.has(index)) {
      // With a selection left behind, nobody could tell what Space marks.
      clear();
      choose({ index });
    }
  };

  const open = (index: number) => {
    if (plan.starts.has(index) && collapsed.has(index)) {
      setClosed([index], () => false);
      showFiles();
    }
  };

  /** Makes a file the current one without going there. */
  const pick = (index: number) => {
    checkChosen();

    if (!plan.starts.has(index)) {
      return;
    }

    if (chosen?.index !== index) {
      chosen = { index, settling: false, scroll: node.scrollTop, viewport: node.clientHeight };
    }

    reportChange();
    reportActive(index);
  };

  let pressing = false;

  const changeNumber = (stop: Stop) => listStops().indexOf(stop) - firstStopIn(stop.block.index);

  /** Goes to a change of the file, or only makes it the current one. */
  const moveToChange = (index: number, change: number, go: boolean) => {
    if (go) {
      choose({ index, change });
      settleLine();

      return;
    }

    const scroll = node.scrollTop;

    chosen = { index, change, settling: false, scroll, viewport: node.clientHeight };
    announced = chosen;
    reportChange();
  };

  /** Remembers where the reader is. Tells later whether they are still there. */
  const holdPlace = (): (() => boolean) => {
    checkChosen();
    const from = chosen;
    const scroll = node.scrollTop - rearranged;

    return () => {
      checkChosen();

      return from ? chosen === from : !chosen && node.scrollTop - rearranged === scroll;
    };
  };

  const isCurrentShown = () =>
    Array.from(mounted.values()).some(({ element, block }) => {
      const drawn = block.row ? undefined : drawnPage(block.page);
      const lines = drawn?.querySelectorAll('[data-current]') ?? [];

      return [...lines, element].some(
        (shown) => shown.hasAttribute('data-current') && isOnScreen(shown),
      );
    });

  /**
   * Marks lines, or takes their marks away. After marking, the next change of the file that is not
   * fully viewed becomes the current one. Says whether the review went on from the lines.
   */
  const markPicked = async (
    picked: readonly Picked[],
    adding: boolean,
    stop: Stop,
    isHere: () => boolean,
  ): Promise<boolean> => {
    const { index } = stop.block;
    const change = changeNumber(stop);
    let isGoing = false;

    if (marks.isViewed(picked) !== adding) {
      const answered = new Promise<void>((resolve) => {
        answer = resolve;
      });

      isGoing = isHere();
      report.lines(picked, adding, isGoing);
      await answered;
    }

    // The review goes on from a file that is finished.
    if (viewed.has(index)) {
      return isGoing && chosen !== undefined && chosen.index !== index;
    }

    const next = adding ? await marks.nextFrom(index, change) : change;

    // The reader can have gone elsewhere by now.
    if (next === undefined || !isHere()) {
      return false;
    }

    moveToChange(index, next, next !== change);

    // The marked lines can be off screen, and the next press may not mark lines that nobody has seen.
    if (next === change && !isCurrentShown()) {
      moveToChange(index, next, true);
    }

    return adding;
  };

  /** Selects the first change from the current one on that is not fully viewed. */
  const selectNext = async () => {
    const { index, change } = chosen ?? {};

    if (index === undefined || collapsed.has(index)) {
      return;
    }

    if (typeof change !== 'number') {
      const isHere = holdPlace();
      const next = await marks.nextFrom(index, 0);

      if (next === undefined || !isHere()) {
        return;
      }

      moveToChange(index, next, true);
    }

    const stop = chosenStop();
    const isStill = holdPlace();
    const hunk = stop && (await marks.hunkOf(stop));

    if (hunk && isStill() && selected().length === 0) {
      select(hunk);
    }
  };

  /** Does one thing at a time, because each press depends on the marks of the one before it. */
  const pressOnce = (action: (isHere: () => boolean) => Promise<void>) => {
    if (pressing) {
      return;
    }

    pressing = true;

    const done = () => {
      pressing = false;
    };

    // A page that cannot load marks nothing.
    action(holdPlace()).then(done).catch(done);
  };

  /** Marks the changed lines that are selected. */
  const pressSelected = () => {
    const pages = selected().flatMap((part) => (part.kind === 'code' ? part.pages : []));

    if (pages.some((page) => lacksChanges(mounted.get(page)))) {
      return;
    }

    pressOnce(async (isHere) => {
      const { found, isLatest } = await readSelected();
      const last = found?.picked.at(-1);

      if (!isLatest || !found || !last) {
        return;
      }

      const top = plan.blocks.find(({ index, page }) => index === last.index && page >= 0);
      const isFirst = last.index === found.first.block.index;
      const stop = isFirst ? stopAt(found.first) : top && listStops()[firstStopIn(top.index)];

      const adding = !marks.isViewed(found.picked);

      // Lines that lose their mark stay selected, so another press marks them again.
      if (adding) {
        clear();
      }

      const wentOn = stop && (await markPicked(found.picked, adding, stop, isHere));

      if (wentOn === true) {
        await selectNext();
      }
    });
  };

  /** What a comment on the current change would be about. */
  const aboutCurrent = async (): Promise<About | undefined> => {
    const stop = currentStop();

    if (!stop || collapsed.has(stop.block.index)) {
      return undefined;
    }

    if (stop.block.row) {
      const hunk = await marks.hunkOf(stop);

      return aboutRows((row) => hunk?.kind === 'blocks' && hunk.blocks.includes(row));
    }

    if (stop.block.rows === undefined) {
      return undefined;
    }

    const lines = await marks.linesOf(stop);
    const { block, row } = stop;
    const covered = { lines, under: lines.new.length > 0 ? 'new' : 'old' } as const;

    return countLines(lines) === 0
      ? undefined
      : { index: block.index, covered, first: { block, row }, last: block };
  };

  /** Finds the page that a new comment is drawn on, from the page of its first line. */
  const pageOf = async ({ covered, first, last }: About): Promise<Block | undefined> => {
    const { block: start } = first;

    if (last.row) {
      return last;
    }

    const search = async (place: number): Promise<Block | undefined> => {
      const block = plan.blocks[place];

      if (block?.index !== start.index) {
        return undefined;
      }

      if (block.rows !== undefined && block.page >= 0) {
        const diff = renderer.diffOf(block, await cache.load(block.page));

        if (diff && comments.fits(covered, diff, aroundOf(block))) {
          return block;
        }
      }

      return search(place + 1);
    };

    return search(plan.blocks.findIndex((block) => key(block) === key(start)));
  };

  const comment = () => {
    if (isHeldBack()) {
      return;
    }

    pressOnce(async (isHere) => {
      const isSelected = selected().length > 0;
      const about = await (isSelected ? aboutSelected() : aboutCurrent());
      const page = about && (await pageOf(about));

      if (!page || !isHere()) {
        return;
      }

      clear();

      if (!mounted.has(key(page))) {
        stopSettling();
        seek(page.top);
        draw();
      }

      comments.add(about.index, about.covered);
    });
  };

  /** Whether the reader sees an error or a page that still loads in the place of a change. */
  const isMissing = (stop: Stop) => {
    const next = stopAfter(stop);

    return Array.from(mounted.values()).some(({ element, block, loading, failed: isBroken }) => {
      const isChange = block.page >= 0 && block.gap === undefined;
      const isInFile = isChange && block.index === stop.block.index;
      const isInside = rowFrom(stop, block) < rowFrom(next, block);
      const isAwaited = loading === true && isOnScreen(element);
      const isUnread = isBroken === true || isAwaited;

      return isInFile && isInside && isUnread;
    });
  };

  const markStop = (stop: Stop) => {
    // Reading the page again here would mark lines that nobody has seen.
    if (isMissing(stop)) {
      return;
    }

    pressOnce(async (isHere) => {
      const { index } = stop.block;
      // Read before the pages load, so a press does what the change on screen says.
      const adding = !marks.isStopViewed(stop);
      const lines = await marks.linesOf(stop);

      const isEmpty = countLines(lines) === 0;
      const isLeft = !adding && (marks.left(index) ?? 0) > 0;

      if (isEmpty || isLeft) {
        const next = await marks.nextFrom(index, changeNumber(stop));

        // A document does not show every line. Those that are left go with the whole file.
        if (next === undefined) {
          report.turned(index);

          return;
        }

        if (isEmpty) {
          if (isHere()) {
            moveToChange(index, next, true);
          }

          return;
        }
      }

      await markPicked([pickIn(stop.block, lines)], adding, stop, isHere);
    });
  };

  /** Whether the reader went to the current change itself, not only to its file. */
  const isPointed = () => (chosenStop() ?? matchStop()) !== undefined;

  const goToLeft = (stop: Stop) => {
    pressOnce(async (isHere) => {
      const { index } = stop.block;
      const next = await marks.nextFrom(index, changeNumber(stop));

      if (next !== undefined && isHere()) {
        moveToChange(index, next, true);
      }
    });
  };

  /** Closes or opens every listed file, and keeps the header of the current one where it is. */
  const foldAll = (closed: boolean) => {
    checkChosen();

    const turned = listed.filter((index) => collapsed.has(index) !== closed);
    const index = chosen?.index ?? current;
    const isTurned = turned.includes(index);
    const keepsLines = index === current && !isTurned;
    const isAway = index !== current && !isBelow(index);

    if (turned.length === 0) {
      return;
    }

    pick(index);

    // The reader can be far below the header of a file that stays as it is.
    if (!chosen || keepsLines || isAway) {
      fold(turned, () => closed, current);

      return;
    }

    stopSettling();

    if (isTurned) {
      forgetChange(index);
    }

    chosen.below = Math.max(0, startOf(index) - scrollPosition());
    chosen.settling = true;
    setClosed(turned, () => closed);
    showFiles();
    seek(chosenTop(index));
    draw();
  };

  /** A file picked with its checkbox above can be off screen. The reader has to see it first. */
  const pressFile = () => {
    if (isHeldBack()) {
      return;
    }

    checkChosen();
    // A scroll just before it can have made another file the current one.
    draw();

    const index = chosen?.index ?? current;

    if (index === current || isBelow(index)) {
      report.turned(index);
    } else {
      visit(index);
    }
  };

  const pressStop = (stop: Stop) => {
    if (!isPointed() && marks.isStopViewed(stop)) {
      goToLeft(stop);
    } else if (isCurrentShown()) {
      markStop(stop);
    } else {
      moveToChange(stop.block.index, changeNumber(stop), true);
    }
  };

  /** Marks the current change. A file without changes is marked as a whole. */
  const pressCurrent = () => {
    checkChosen();
    draw();

    const stop = currentStop();
    const index = stop?.block.index ?? chosen?.index ?? current;

    if (viewed.has(index) && !(stop && isPointed())) {
      report.skipped(index);

      return;
    }

    // What is left of the file is already counted for its other diff.
    if (stop && isTurning(index)) {
      return;
    }

    // Something besides lines can change after all of them were viewed, such as the file's mode.
    if (!stop || marks.left(index) === 0) {
      pressFile();
    } else {
      pressStop(stop);
    }
  };

  /** Marks what is selected, or the current change. */
  const pressPart = () => {
    if (pressing || isHeldBack()) {
      return;
    }

    if (selected().length > 0) {
      pressSelected();
    } else {
      pressCurrent();
    }
  };

  const changeAt = ({ block, element }: Mounted, event: MouseEvent) => {
    const onLine = event.composedPath().some((item) => {
      const { lineType, gutterBuffer } = item instanceof HTMLElement ? item.dataset : {};

      // The empty space beside lines that only the other version has is part of their change.
      return lineType?.startsWith('change-') === true || gutterBuffer === 'buffer';
    });

    const isChange = onLine || block.row?.changed === true;

    if (block.page < 0 || !isChange) {
      return undefined;
    }

    const stops = listStops();
    const depth = event.clientY - element.getBoundingClientRect().top;

    const place = firstStop(stops, (stop) => {
      const isHere = stop.block === block && depthOf(stop) <= depth;

      return isHere || stop.block.top < block.top;
    });

    const stop = stops[place - 1];

    return stop?.block.index === block.index ? stop : undefined;
  };

  /** The change that the pointer is at the colored edge of, which reaches to the line number. */
  const edgeAt = (event: MouseEvent) => {
    const { target } = event;
    const items = Array.from(mounted.values());
    const item = items.find(({ element }) => target instanceof Node && element.contains(target));
    const colored = item?.block.row ? item.element : (numberCell(event) ?? emptyCell(event));

    if (!item || !colored) {
      return undefined;
    }

    const { left, width: full } = colored.getBoundingClientRect();
    const isEmpty = colored.dataset.gutterBuffer !== undefined;
    const reach = isEmpty ? full : Math.max(edgeWidth, numberStart(colored) ?? 0);

    return event.clientX - left < reach ? changeAt(item, event) : undefined;
  };

  const scrolled = () => {
    if (swap) {
      isBehind = true;

      return;
    }

    if (measureWidth() !== width) {
      followWidth();
    }

    isScrolling = true;

    try {
      draw();
    } finally {
      isScrolling = false;
    }

    resume();
  };

  const actions = {
    edgeAt,
    refresh,
    switchMode,
    openRows,
    openGap,
    followFocus,
    noteLine,
    turnWhole,
    noteLearned,
    showLearned,
    pin,
    settleLine,
    arrangeCode,
    markChange,
    placeAfterDraw,
    notesOn,
    markComments,
    placeComments,
    comment,
    followWidth,
    showSelected,
    pressSelected,
    finishSwap,
    scrolled,
  };

  const observer = new ResizeObserver((entries) => {
    if (measureWidth() === width) {
      adjust(entries);
    } else {
      followWidth(entries);
    }
  });

  node.addEventListener('scroll', scrolled, { signal, passive: true });

  const pickChange = (item: Mounted, event: PointerEvent) => {
    const stop = changeAt(item, event);

    if (stop) {
      const number = changeNumber(stop);

      moveToChange(stop.block.index, number, false);
    }
  };

  let pointed: Stop | HTMLElement | undefined;

  /** Lights up what a click selects: a change at its edge, or a line at its number. */
  const pointAt = (event?: MouseEvent) => {
    const stop = event && edgeAt(event);
    const next = stop ?? (event && numberCell(event));

    if (next === pointed) {
      return;
    }

    pointed = next;

    const line = event && !stop ? numberAt(event) : undefined;

    light(line && { kind: 'code', ranges: [line] });

    const show = (hunk: Hunk | undefined) => {
      if (pointed === stop) {
        light(hunk);
      }
    };

    if (stop) {
      // A page that cannot load lights up nothing.
      marks
        .hunkOf(stop)
        .then(show)
        .catch(() => undefined);
    }
  };

  node.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons === 0) {
        pointAt(event);
      }
    },
    { signal },
  );

  // A scroll moves the hunk away from the pointer.
  for (const event of ['pointerleave', 'scroll']) {
    node.addEventListener(
      event,
      () => {
        pointAt();
      },
      { signal },
    );
  }

  root.addEventListener(
    'pointerdown',
    (event) => {
      const { target, button } = event;

      const opensMenu = onMac && event.ctrlKey;

      if (button === 0 && !opensMenu && target instanceof Node) {
        const item = Array.from(mounted.values()).find(({ element }) => element.contains(target));

        if (item) {
          pick(item.block.index);
          pickChange(item, event);
        }
      }
    },
    { signal },
  );

  root.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) {
        return;
      }

      const button = event.target.closest('button');

      if (button?.dataset.file !== undefined) {
        const index = Number(button.dataset.file);

        pick(index);
        toggle(index);
      }
    },
    { signal },
  );

  // Nothing has the focus once the review is empty, and Escape has to work then too.
  document.addEventListener(
    'keydown',
    (event) => {
      const { target } = event;
      const isInside = target instanceof Node && root.contains(target);
      const isHere = isInside || target === document.body;

      if (event.key !== 'Escape' || !isHere || event.defaultPrevented) {
        return;
      }

      // One thing at a time: first what is selected in the diff, then the selected files.
      if (selected().length > 0 || isPicking()) {
        clear();
      } else {
        report.escaped();
      }
    },
    { signal },
  );

  const enter = (index: number, change: 'first' | 'last') => {
    if (plan.starts.has(index)) {
      clear();
      choose({ index, change });
      settleLine();
    }
  };

  /** Goes to the next change (1) or the previous one (-1), from the last one or from the screen. */
  const step = (direction: 1 | -1) => {
    clear();
    checkChosen();

    const stops = listStops();
    const last = chosenStop();
    const end = direction > 0 ? 'first' : 'last';

    // Its other changes are not known yet, and going on would pass them by.
    if (last && isPending(last) && chosen?.change === end) {
      return;
    }

    const place = last ? stops.indexOf(last) + direction : stopFromScreen(direction);
    const stop = stops[place];

    if (stop) {
      const { index } = stop.block;
      const change = isPending(stop) ? end : place - firstStopIn(index);

      choose({ index, change });
      settleLine();
    } else {
      report.passed(chosen?.index ?? current, direction);
    }
  };

  /** The line of the match last jumped to. A removed one has no line, only its change. */
  const matchedLine = () => {
    const match = matchPlace() && searching?.lines[searching.row];

    return match && match.kind !== 'removed' ? { index: match.file, line: match.line } : undefined;
  };

  const locateReader = (wanted: number) => {
    checkChosen();
    // A scroll just before it can have made another file the current one.
    draw();

    const stop = currentStop();
    const near = stop?.block.index ?? chosen?.index ?? current;
    const only = wanted < 0 ? undefined : wanted;
    const index = only ?? near;
    const atChange = stop?.block.index === index ? places.atStop(stop) : places.inFile(index);
    const match = matchedLine();
    const change = match?.index === index ? match : atChange;

    const tell = (found = change) => {
      if (!signal.aborted) {
        report.located(found.index, found.line);
      }
    };

    places
      .inSelection(selected(), only)
      // Without its page, a selection has no line, and the change is the closest known place.
      .catch(() => undefined)
      .then(tell)
      .catch(reportError);
  };

  watchSpace(() => {
    // Otherwise a press right after the click would mark something else.
    if (!isPicking()) {
      pressPart();
    }
  }, signal);

  const seenLines = (index: number) => {
    const { top, bottom } = node.getBoundingClientRect();
    const atTop = checkHeld() ?? lineAtTop();

    // The held line knows which of its wrapped rows is at the top.
    const atHeldRow = (seen: SeenLine, { page, side, line }: NonNullable<typeof held>['place']) => {
      const isSameSide = atTop?.place.page === page && atTop.place.side === side;

      return isSameSide && atTop.place.line === line
        ? { ...seen, offset: atTop.offset, top: atTop.top }
        : seen;
    };

    return Array.from(mounted.values())
      .flatMap(({ block, element }) => {
        const isOwn = block.index === index && block.rows !== undefined && isOnScreen(element);
        const drawn = isOwn ? drawnPage(block.page) : undefined;
        const text = cache.peek(block.page);

        const lines =
          drawn && text !== undefined ? seenOn(drawn, readLines(text), { top, bottom }) : [];

        return lines.map(({ line, ...seen }) => {
          const place = { page: block.page, side: seen.side, line };

          return atHeldRow(seen, place);
        });
      })
      .toSorted((a, b) => a.top - b.top);
  };

  const seenRows = (index: number) => {
    const scroll = scrollPosition();
    const view = scroll + node.clientHeight;

    return plan.blocks.flatMap(({ index: own, row, top, height }) => {
      const isSeen = own === index && top + height > scroll && top < view;
      const text = row && isSeen && !row.gap ? textOf(row) : '';

      return text.trim() === '' ? [] : [{ text, top: top - scroll }];
    });
  };

  const keepPlace = (): KeptReview['place'] => {
    const block = plan.blocks[locate(plan.blocks, scrollPosition())];

    if (!block) {
      return undefined;
    }

    const { index, file } = block;
    const isInside = block.page >= 0;

    const scroll = scrollPosition();

    // Lines that the reader opened have numbers after all pages of the diff.
    const code = plan.blocks
      .slice(plan.blocks.indexOf(block))
      .find((other) => other.rows !== undefined && other.gap === undefined);

    const page = code?.index === index ? code.page : Infinity;

    const below = Array.from(plan.starts.keys(), (other) => ({
      index: other,
      top: startOf(other) - scroll,
    }));

    return {
      index,
      isInside,
      past: scroll - startOf(index),
      page: Math.max(0, page - pagesIn(file, drawing.layout).first),
      lines: isInside ? seenLines(index) : [],
      rows: isInside && documents.rendered.has(index) ? seenRows(index) : [],
      below: below.filter(({ top }) => top > 0 && top < node.clientHeight),
    };
  };

  let isReturning = false;

  const waitWhile = async (isBusy: () => boolean): Promise<void> => {
    if (!signal.aborted && isBusy()) {
      await waitForStep();
      await waitWhile(isBusy);
    }
  };

  const keep = (): Omit<KeptReview, 'sameBase'> => {
    checkChosen();

    const canTurn = Array.from(files.entries()).filter(
      ([index, { markdown, image }]) => (markdown ?? image) === true && !failed.has(index),
    );

    const openedRows = Array.from(documents.loaded).map(([index, { rows, expanded }]) => {
      const texts = Array.from(expanded).flatMap((place) => {
        const row = rows[place];

        return row && !row.changed ? textOf(row) : [];
      });

      return [index, new Set(texts)] as const;
    });

    return {
      // On the way back, the place is still the one to go back to.
      place: isReturning ? older.place : keepPlace(),
      picked: chosen?.index === current ? undefined : chosen?.index,
      rendered: new Map(canTurn.map(([index]) => [index, documents.rendered.has(index)])),
      opened: gaps.keep(),
      openedRows: new Map(openedRows.filter(([, texts]) => texts.size > 0)),
    };
  };

  /** The hidden lines of a file that are open, which have pages of their own. */
  const openedPages = (index: number): readonly ReadPage[] =>
    plan.blocks.flatMap(({ index: own, page }) => {
      const opened = own === index ? gaps.openedAt(page) : undefined;

      const left = Array.from({ length: opened?.lines ?? 0 }, (_, line) => ({
        number: (opened?.old ?? 0) + line,
        text: '',
        isChanged: false,
      }));

      return opened ? [{ page, lines: { left, right: [] } }] : [];
    });

  type KeptPlace = NonNullable<KeptReview['place']>;

  const findKept = async ({ index, page, lines }: KeptPlace, isSure: boolean) => {
    const file = files[index];

    if (!file || lines.length === 0 || collapsed.has(index)) {
      return undefined;
    }

    const { first, pages } = pagesIn(file, drawing.layout);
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
        findAgain(lines, all, older.sameBase.has(index), isSure) ??
        (isLast ? undefined : await findFrom(next))
      );
    };

    return findFrom(0);
  };

  const isLoading = () => {
    const items = Array.from(mounted.values());

    return items.some(({ element, loading }) => loading === true && isOnScreen(element));
  };

  /** Goes back to the first line of the file at the top that is still there. */
  const returnToLine = async (place: KeptPlace, isSure: boolean) => {
    const found = await findKept(place, isSure);

    // The review can have been shown without waiting any longer, and nothing moves after that.
    if (!found || !isReturning || signal.aborted) {
      return false;
    }

    const { side, offset, top, start } = found.line;
    const now = { page: found.page, side, line: found.place };

    seekLine({ place: now, offset, top, index: place.index, scroll: 0 }, now, start);
    draw();
    settleLine();

    return true;
  };

  /** Puts the start of a file back where it was. The files above can still get another height. */
  const returnToStart = async ({ index, top }: KeptPlace['below'][number]) => {
    const hold = () => {
      seek(startOf(index) - top);
      draw();
    };

    hold();
    await waitWhile(() => isReturning && isLoading());

    if (isReturning && !signal.aborted) {
      hold();
    }
  };

  const returnInside = async (place: KeptPlace) => {
    // Hidden lines at the end of the file open only once their number is known.
    if (older.opened.has(place.index)) {
      await waitWhile(() => isReturning && gaps.awaitsEnd(place.index));
      showLearned();
    }

    const next = place.below.find(({ index }) => plan.starts.has(index));

    if (await returnToLine(place, next !== undefined)) {
      return;
    }

    if (next) {
      await returnToStart(next);
    }
  };

  /** Goes back to what is still there of what was on screen, or else to the start of the file. */
  const returnToKept = async (place: KeptPlace) => {
    const { index, isInside, past, lines, rows } = place;

    if (!plan.starts.has(index)) {
      return;
    }

    const isDocument = rows.length > 0 && documents.rendered.has(index) && !collapsed.has(index);
    const distance = lines.length + rows.length > 0 ? 0 : past;

    lostRows = isDocument ? place : undefined;
    seek(startOf(index) + distance);
    draw();
    await waitWhile(() => isReturning && lostRows !== undefined);

    if (isInside && !hasFoundRow) {
      await returnInside(place);
    }
  };

  const isReady = () => {
    const isPlaced = !isReturning && lostRows === undefined;

    return isPlaced && !isLoading() && isDrawn();
  };

  const ready = async () => {
    const end = performance.now() + readyLimit;

    await waitWhile(() => performance.now() < end && !isReady());

    isReturning = false;
    lostRows = undefined;
  };

  const codeOf = (index: number) =>
    plan.blocks.filter((block) => block.index === index && block.rows !== undefined);

  const writing = (reviewed: readonly Comment[]): Writing => {
    const { texts, cursor } = comments.writing(reviewed);
    const written = comments.editing();
    const block = heldBlock();

    return cursor && written && block
      ? { texts, cursor: { ...cursor, part: codeOf(written.index).indexOf(block) } }
      : { texts, ...(cursor && { cursor }) };
  };

  /** Reads a rendered document that is off screen, for the row that a comment is under. */
  const readDocument = async (index: number) => {
    const block = plan.blocks.find((other) => other.index === index && other.loading === true);
    const fetched = block && prefetcher.takeDoc(index);
    const loading = fetched ?? (block && loadPreview(block, signal));
    const [view] = await Promise.allSettled([loading]);

    if (view.status === 'fulfilled' && view.value && !documents.loaded.has(index)) {
      documents.loaded.set(index, view.value);
      openKeptRows(index, view.value);
      refresh(index);
    }
  };

  const findPage = async (id: string, part: number) => {
    const written = comments.find(id);

    if (!written) {
      return undefined;
    }

    const end = performance.now() + readyLimit;

    if (documents.rendered.has(written.index)) {
      let isRead = false;

      const finish = () => {
        isRead = true;
      };

      // One that takes longer shows its comment later.
      readDocument(written.index).then(finish).catch(finish);
      await waitWhile(() => performance.now() < end && !isRead);

      return undefined;
    }

    const code = codeOf(written.index).map((block, place) => ({
      block,
      far: Math.abs(place - part),
    }));

    const closest = code.toSorted((one, other) => one.far - other.far);

    const findIn = async ([next, ...others]: typeof closest): Promise<
      ReturnType<typeof key> | undefined
    > => {
      if (!next || performance.now() > end) {
        return undefined;
      }

      const { block } = next;
      // A page that cannot be read says so where it is drawn.
      const [page] = await Promise.allSettled([cache.load(block.page)]);
      const diff = page.status === 'fulfilled' ? renderer.diffOf(block, page.value) : null;

      return diff && comments.fits(written, diff, aroundOf(block)) ? key(block) : findIn(others);
    };

    return findIn(closest);
  };

  comments.set(initial.comments);
  root.inert = files.length > 0 && listed.length === 0;
  observer.observe(node);
  observer.observe(ruler.columns);
  const seenBefore = older.place ? listed : [];

  openAlone(seenBefore);
  draw();
  report.layout(drawing.layout);

  reportShown(older.opened.keys());

  if (older.place) {
    const done = () => {
      // The review can have been shown without waiting for this.
      const isInTime = isReturning;

      isReturning = false;

      if (isInTime && older.picked !== undefined) {
        pick(older.picked);
      }
    };

    isReturning = true;
    // Without its pages, the reader starts at the top of the file.
    returnToKept(older.place).then(done).catch(done);
  }

  const widthObserver = new ResizeObserver(changedWidth);

  widthObserver.observe(ruler.card);
  widthObserver.observe(ruler.columns);

  return {
    toggle,
    turnWhole,
    foldAll,
    mark,
    pick,
    turnFile: pressFile,
    part: pressPart,
    copy,
    locate: locateReader,
    comment,
    showComments: comments.set,
    writing,
    write(next: Writing, page?: ReturnType<typeof key>): void {
      if (next.cursor && page !== undefined) {
        heldPage = { id: next.cursor.id, page };
      }

      comments.write(next);
      // The comment with the cursor can be far from the code on screen.
      lastDrawnPlan = undefined;
      draw();
    },
    keep,
    sayStates,
    ready,
    findPage,
    show(): void {
      delete root.dataset.waiting;

      if (unreported !== undefined) {
        reportActive(unreported);
      }
    },
    visit,
    open,
    search(next: Search | undefined): void {
      // The line on screen stays where it is once the search ends.
      if (!next && chosen?.match) {
        stopSettling();
        delete chosen.match;
      }

      searching = next;
      matches.set(next);
      mounted.forEach(matches.show);
    },
    match(): void {
      const index = searching?.lines[searching.row]?.file;

      if (index !== undefined && plan.starts.has(index)) {
        open(index);
        choose({ index, match: 'found' });
        settleLine();
      }
    },
    step,
    first(index: number): void {
      enter(index, 'first');
    },
    last(index: number): void {
      enter(index, 'last');
    },
    choose(next: Choice): void {
      if (!isSame(next, choice)) {
        choice = next;
        arrangeCode();
      }
    },
    saveWith(next: typeof CommentKey.Type): void {
      commentKey = next;
    },
    hide(next: Whitespace): void {
      const isAlike =
        next.hideWhitespace === whitespace.hideWhitespace && next.exposed === whitespace.exposed;

      if (!isAlike) {
        const index = chosen?.index ?? -1;
        const wasHiding = isHiding(index);

        whitespace = next;

        // The place of an earlier match is in the diff that goes away.
        if (chosen?.match && files[index]?.quiet && isHiding(index) !== wasHiding) {
          stopSettling();
          delete chosen.match;
        }

        arrangeWhitespace();
      }
    },
    // Files and pages keep their numbers, so the reading position and the open diffs survive.
    arrange(next: readonly number[]): void {
      checkChosen();

      const place = placeAtTop();
      const scroll = node.scrollTop;

      // A picked file that never reached the top must not pull the reader away from the one there.
      if (chosen && Math.abs(scrollPosition() - chosenTop(chosen.index)) >= 1) {
        stopSettling();
      }

      const seen = pickedInView();
      const wasListed = listed;

      listed = next;
      openAlone(wasListed);

      root.inert = files.length > 0 && listed.length === 0;

      showFiles();

      if (chosen && !plan.starts.has(chosen.index)) {
        chosen = undefined;
      }

      const picked = chosenTop(chosen?.index ?? nextListed(place));

      lost = undefined;

      if (!holdPosition(place.anchor, place.delta)) {
        seek(picked);
        lost = place.anchor && { ...place, scroll: node.scrollTop };
      }

      keepSeen(seen);

      if (picked > scrollPosition() + node.clientHeight) {
        chosen = undefined;
      }

      rearranged += node.scrollTop - scroll;
      draw();
    },
    close(): void {
      clearTimeout(noting);
      clearTimeout(idleTimer);

      if (learnFrame !== undefined) {
        cancelAnimationFrame(learnFrame);
      }

      cancelSwap();
      pendingRepaint.clear();
      observer.disconnect();
      widthObserver.disconnect();
      matches.set(undefined);
      comments.close();
      controller.abort();
      prefetcher.close();
      prune(new Set());
      cache.clear();
      renderer.close();
      root.replaceChildren();
    },
  };
};
