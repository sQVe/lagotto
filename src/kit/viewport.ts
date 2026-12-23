import { addLines, countLines, noLines } from '../lineRanges.ts';
import type { LineRange } from '../lineRanges.ts';
import { codeStyle, isSameStyle, lineHeight } from './codeStyle.ts';
import type { CodeStyle } from './codeStyle.ts';
import { attachHeader, dockInput, showViewed } from './fileHeader.ts';
import { drawGap } from './gapRow.ts';
import { gapStore } from './gaps.ts';
import type { From, OldReaders, Shown } from './gaps.ts';
import { lineBelow, distanceTo } from './heldLine.ts';
import type { HeldLine } from './heldLine.ts';
import { horizontal } from './horizontal.ts';
import { keptView } from './keptView.ts';
import type { Row } from './markdown.ts';
import { depthIn, matchMarks, panTo, placeOf } from './matchMarks.ts';
import type { Search } from './matchMarks.ts';
import { pageCache } from './pageCache.ts';
import { pagePrefetch } from './pagePrefetch.ts';
import { pageRenderer } from './pageRenderer.ts';
import type { DiffSlot, Drawing } from './pageRenderer.ts';
import { describePart, partButton, partMarks, pickIn } from './partMarks.ts';
import type { Part, Picked, PickedLines } from './partMarks.ts';
import { pagesIn, placeIn } from './place.ts';
import type { Layout } from './place.ts';
import { onMac } from './platform.ts';
import { loadDocument, loadPictures, renderRow, reveal, rowsToOpen } from './prose.ts';
import { blockWith, codeFrom, numberOf, stretchesIn, withoutWhitespace } from './quietDiff.ts';
import {
  blockKey as key,
  canvasHeight,
  canvasScale,
  dockedHeader,
  fileStart,
  isGap,
  isPicture,
  layout,
  locate,
  scrollLanding,
  windowBlocks,
} from './reviewLayout.ts';
import type { Block, Documents, FileEntry } from './reviewLayout.ts';
import { pixels, rowHeights } from './rowHeights.ts';
import { newSpan } from './rowLines.ts';
import { selection } from './selection.ts';
import type { Read, Passage } from './selection.ts';
import { afterResize } from './settle.ts';
import { watchSpace } from './spaceKey.ts';
import {
  firstStop,
  isPending,
  markLines,
  rowFrom,
  rowTop,
  showViewedLines,
  stopIn,
  stopsIn,
} from './stops.ts';
import type { Stop } from './stops.ts';
import { setTip } from './Tooltip.ts';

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
  /** The button of each change that starts here, by its row. */
  buttons?: Map<number, HTMLButtonElement> | undefined;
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
  readonly parts: readonly Part[];
  readonly changed: readonly number[];
}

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

/** Whether to go on after a press, and whether the reader is still where they pressed. */
interface Going {
  readonly go: boolean;
  readonly isHere: () => boolean;
}

/** One of the changes of a file, or its first or last one once its preview has loaded. */
type Change = number | 'first' | 'last';

const isSame = (a: Choice, b: Choice) =>
  a.layout === b.layout && a.wrap === b.wrap && isSameStyle(a, b);

const immediateOverscan = { behind: 240, ahead: 240, maxCodeRows: 360 };
const overscan = { behind: 500, ahead: 1000, maxCodeRows: 360 };
// Zoom can lower Chromium’s canvas limit. Scale against the scroll range it actually exposes.
const canvasLimit = 30_000_000;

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

/** Moves the focus to a row, and shows it to a reader without a pointer. */
const focusRow = (target: HTMLElement) => {
  target.focus({ preventScroll: true });

  if (!isPointing()) {
    target.scrollIntoView({ block: 'nearest' });
  }
};

/** Whether some of the diff could not be read. Unchanged code that the reader opened does not count. */
const lacksChanges = (item: Mounted | undefined) =>
  item?.failed === true && item.block.gap === undefined;

const cacheSize = 64;

/** The room above a change, for the lines that come before it. */
const leadLines = 3;

export const viewport = (
  root: HTMLElement,
  given: readonly FileEntry[],
  { page: read, base, before, after, ...old }: Readers,
  report: {
    active: (index: number) => void;
    /** A change was reached, at a line or a removed line of a file, or at 0 when it has none. */
    reached: (index: number, line: number, removed: boolean) => void;
    closed: (indices: readonly number[]) => void;
    /** How much files show and which hidden lines are open, when that changed. */
    shown: (now: ReadonlyMap<number, Told>) => void;
    layout: (drawn: Layout) => void;
    copying: (step: 'started' | 'failed') => void;
    /** The checkbox of a file was clicked. */
    view: (index: number) => void;
    space: (index: number) => void;
    /** The button for whitespace changes of a file was clicked. */
    whitespace: (index: number) => void;
    /** Lines were marked, or their marks were taken away. */
    lines: (picked: readonly Picked[], viewed: boolean, go: boolean) => void;
  },
  initial: Choice & Viewed & Whitespace & { listed: readonly number[]; rendered: boolean },
): {
  jump: (index: number) => void;
  visit: (index: number) => void;
  pick: (index: number) => void;
  /** Does what Space does. */
  space: () => void;
  /** Does what Shift+Space does. */
  part: () => void;
  step: (direction: number) => void;
  arrange: (next: readonly number[]) => void;
  choose: (next: Choice) => void;
  /** Shows each file with or without its whitespace changes. */
  hide: (next: Whitespace) => void;
  toggle: (index: number) => void;
  /** Shows all code of a file, or hides the unchanged code again. */
  turnWhole: (index: number) => void;
  /** Closes or opens every listed file. */
  foldAll: (closed: boolean) => void;
  mark: (next: Viewed) => void;
  /** Marks what the reader searches for. */
  search: (next: Search | undefined) => void;
  /** Goes to the current match, and opens its file. */
  match: () => void;
  copy: () => void;
  close: () => void;
} => {
  const controller = new AbortController();
  const { signal } = controller;
  const dock = document.createElement('div');
  const node = document.createElement('div');

  dock.className = 'fileDock';
  dock.style.height = pixels(rowHeights.windowHeader);
  node.className = 'diff';
  node.tabIndex = 0;
  root.replaceChildren(dock, node);
  dockInput(dock, node, signal);

  let whitespace: Whitespace = initial;

  const isHiding = (index: number) =>
    whitespace.hideWhitespace && !whitespace.exposed.includes(index);

  const entryOf = (file: FileEntry, index: number) =>
    isHiding(index) ? withoutWhitespace(file) : file;

  /** The files with the diff that is drawn now. */
  const files = given.map(entryOf);

  const gaps = gapStore(files, read, old, signal, (index) => {
    actions.learn(index);
  });

  const cache = pageCache(gaps.read);
  const ruler = columnRuler();

  node.append(ruler.card);

  let choice: Choice = initial;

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

  const { paint, retain, forget, copy, selected, clear } = selection(
    root,
    node,
    cache.load,
    signal,
    passages,
    () => plan.pages,
    report.copying,
    () => {
      actions.showSelected();
    },
  );

  const pan = horizontal();
  const collapsed = new Set<number>();
  let viewed = new Set(initial.viewed);
  let outdated = new Set(initial.changed);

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

    const document = initial.rendered && file.markdown === true;

    if (document || isPicture(file)) {
      documents.rendered.add(index);
    }
  }

  const makePlan = () =>
    layout(files, collapsed, heights, documents, listed, drawing.layout, gaps, rowHeight());

  let plan = makePlan();
  const startOf = (index: number) => plan.starts.get(index) ?? 0;
  const mounted = new Map<ReturnType<typeof key>, Mounted>();
  const canvas = document.createElement('div');

  canvas.className = 'canvas';
  node.append(canvas);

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

  /** What the page knows about a file. Until it hears something, no lines are open there. */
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

  /** Whether a file hides whitespace changes, or nothing when it has none to hide. */
  const whitespaceOf = (index: number): 'hidden' | 'shown' | undefined => {
    if (!whitespace.hideWhitespace || !files[index]?.quiet) {
      return undefined;
    }

    return isHiding(index) ? 'hidden' : 'shown';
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
      changed: outdated.has(index),
      left: marks.left(index),
      whitespace: whitespaceOf(index),
      view: report.view,
      turnWhitespace: report.whitespace,
    };
  };

  let pendingVisible = 0;
  let scrollDirection: 1 | -1 = 1;
  let lastScrollTop = 0;
  let lastDrawnTop = -1;
  let lastDrawnHeight = -1;
  let lastDrawnPlan: typeof plan | undefined;
  let needsResize = false;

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
    if (!signal.aborted) {
      actions.settleLine();
      resume();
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
    queueMicrotask(settle);
    pendingVisible = Math.max(0, pendingVisible - 1);

    if (pendingVisible === 0) {
      prefetcher.schedule();
    }
  };

  const displayCode = (item: Mounted, block: Block, text: string) => {
    const { element } = item;

    const repaint = () => {
      const shadow = element.querySelector('diffs-container')?.shadowRoot;

      if (!drawing.wrap) {
        shadow?.querySelectorAll<HTMLElement>('pre > code').forEach((code) => {
          const side = code.hasAttribute('data-deletions') ? 'left' : 'right';

          pan(code, block.index + ':' + side, item.controller.signal);
        });
      }

      paint();
      actions.markChange([item]);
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
    item.slot = renderer.mount(element, block, text, { paint: repaint, drawn });

    if (!status.drawn) {
      startForeground(item);
    }
  };

  const loadPreview = (block: Block, item: Mounted) => {
    const { index, file } = block;
    const preloaded = prefetcher.adoptDoc(index, item.controller.signal);

    if (preloaded) {
      return preloaded;
    }

    if (file.picture === true) {
      return loadPictures(index, before, after, item.controller.signal);
    }

    return loadDocument(
      index,
      file,
      base,
      cache.load,
      item.controller.signal,
      expansions.get(index),
    );
  };

  const attachLoading = (block: Block, item: Mounted) => {
    const { element } = item;
    const { index } = block;

    element.textContent = 'Reading preview…';
    element.style.height = block.height + 'px';

    const ready = prefetcher.takeDoc(index);
    const loading = ready ? Promise.resolve(ready) : loadPreview(block, item);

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
        const destination = current === index ? targets.get(index) : undefined;

        targets.delete(index);
        actions.refresh(index, destination);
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
        if (mounted.get(key(block)) === item) {
          displayCode(item, block, text);
        } else {
          finishForeground(item);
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

  const attach = (block: Block) => {
    const element = document.createElement('div');
    const item: Mounted = { element, block, controller: new AbortController() };

    mounted.set(key(block), item);
    canvas.append(element);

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
  const scrollPosition = () => landing.read(node.scrollTop, scale, maximum);

  const trackChosen = () => {
    if (chosen) {
      chosen.scroll = node.scrollTop;
      chosen.viewport = node.clientHeight;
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
    trackChosen();
  };

  let lastPlanTop = -1;
  let lastViewportHeight = -1;

  const resize = (force = false) => {
    const viewportHeight = node.clientHeight;

    if (!force && plan.top === lastPlanTop && viewportHeight === lastViewportHeight) {
      return;
    }

    lastPlanTop = plan.top;
    lastViewportHeight = viewportHeight;
    const height = canvasHeight(plan.top, viewportHeight);

    maximum = height - viewportHeight;
    canvas.style.height = Math.min(height, canvasLimit) + 'px';
    scale = canvasScale(height, viewportHeight, node.scrollHeight - viewportHeight);
    trackChosen();
  };

  /** The held line, unless the reader has scrolled since. */
  const checkHeld = () => (held?.scroll === scrollPosition() ? held : undefined);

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

  /** How far below the top of its block a change is. Until its page is drawn, that is a guess. */
  const depthOf = ({ block, row }: Pick<Stop, 'block' | 'row'>): number => {
    const item = mounted.get(key(block));
    const drawn = drawnPage(block.page);
    const top = drawn && rowTop(drawn, drawing.layout, row);

    if (item && top !== undefined) {
      return top - item.element.getBoundingClientRect().top;
    }

    // A page that cannot load says so in its first row.
    const isMissing = item?.loading === false && !drawn;

    return isMissing ? 0 : row * rowHeight();
  };

  const topOf = (stop: Stop) => stop.block.top + depthOf(stop);

  /** Where to scroll for a change. The start of a file has no lines of its own above it. */
  const landingOf = (stop: Stop) =>
    Math.max(startOf(stop.block.index), topOf(stop) - leadLines * rowHeight());

  const matchPlace = () =>
    chosen?.match && searching && placeOf(searching, plan.blocks, drawing.layout);

  /** Where to scroll for the match last gone to. */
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

  /** Counts from the screen again, because the file is drawn in another way. */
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

    return top >= -1 && top < node.clientHeight;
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

  /** The change that holds the match last gone to. */
  const matchStop = (): Stop | undefined => {
    const line = searching?.lines[searching.row];
    const place = matchPlace();
    const stop = place && line?.kind !== 'unchanged' ? stopAt(place) : undefined;

    return stop?.block.index === line?.file ? stop : undefined;
  };

  /** The change that Shift+Space marks: the one last jumped to, or the first on screen. */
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
      return next;
    }

    const above = stops[below - 1];

    // A long change can start above the screen.
    return [above, next, first].find((stop) => stop?.block.index === index);
  };

  const showButton = (item: Mounted, stop: Stop, isCurrent: boolean) => {
    item.buttons ??= new Map();
    let button = item.buttons.get(stop.row);

    if (!button) {
      button = partButton(() => {
        actions.pressStop(stop.block.index, stop.row, item);
      });

      item.buttons.set(stop.row, button);
      item.element.append(button);
    }

    const isViewed = marks.isStopViewed(stop);

    button.textContent = describePart(undefined, isViewed);
    button.ariaLabel = isViewed ? 'Mark change as not viewed' : 'Mark change as viewed';
    button.style.top = pixels(depthOf(stop));
    button.toggleAttribute('data-viewed', isViewed);
    button.toggleAttribute('data-shown', isCurrent);
  };

  const showButtons = (item: Mounted, currentOne: Stop | undefined) => {
    const { block } = item;
    const stops = listStops();
    const first = firstStop(stops, (stop) => stop.block.top < block.top);
    const rows = new Set<number>();

    for (let place = first; stops[place]?.block === block; place++) {
      const stop = stops[place];

      if (stop && stop.line > 0) {
        rows.add(stop.row);
        showButton(item, stop, stop === currentOne);
      }
    }

    for (const [row, button] of item.buttons ?? []) {
      if (!rows.has(row)) {
        button.remove();
        item.buttons?.delete(row);
      }
    }
  };

  const isRowViewed = ({ index, row }: Block) => {
    if (row?.changed !== true) {
      return false;
    }

    const lines = row.lines ?? noLines;

    return countLines(lines) > 0 ? marks.isViewed([{ index, lines }]) : viewed.has(index);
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
      markLines(drawn, drawing.layout, from, to);
      showViewedLines(drawn, marks.viewed(block.index));
    }

    if (drawn || block.row) {
      showButtons(item, stop);
    }
  };

  /** Sets apart the lines that are viewed, and those of the current change. */
  const markChange = (items: Iterable<Mounted>) => {
    const stop = currentStop();
    const next = stop && stopAfter(stop);

    for (const item of items) {
      // Unchanged code that the reader opened is part of no change.
      if (item.block.page >= 0 && item.block.gap === undefined) {
        markItem(item, stop, next);
      }
    }
  };

  /** The button for the selected lines. A newer selection makes an older answer worthless. */
  const selectedButton = partButton(() => {
    actions.pressSelected(false);
  });

  let asked = 0;
  let selectedLines: PickedLines | undefined;

  /** Puts the button at the first selected row, or at the top of the screen when that is above it. */
  const placeSelected = () => {
    const first = selectedLines?.first;

    if (!first) {
      return;
    }

    const item = mounted.get(key(first.block));
    const start = item?.top === undefined ? undefined : item.top + depthOf(first);
    const isAbove = first.block.top < scrollPosition();

    // What is far below is not drawn, and has no place yet.
    selectedButton.hidden = start === undefined && !isAbove;
    selectedButton.style.top = pixels(Math.max(start ?? 0, node.scrollTop));
  };

  const readSelected = async () => {
    const turn = ++asked;
    const now = selected();
    const found = now && (await marks.linesIn(now));

    return { found, isLatest: turn === asked && !signal.aborted };
  };

  const showPicked = (found: PickedLines | undefined) => {
    selectedLines = found;
    node.toggleAttribute('data-selected-lines', found !== undefined);

    if (!found) {
      selectedButton.remove();

      return;
    }

    const isViewed = marks.isViewed(found.picked);
    const size = found.picked.reduce((total, { lines }) => total + countLines(lines), 0);

    selectedButton.textContent = describePart(size, isViewed);
    node.dataset.menuIndex = isViewed ? '2' : '1';
    canvas.append(selectedButton);
    placeSelected();
  };

  const showSelected = () => {
    const turn = asked + 1;

    readSelected()
      .then(({ found, isLatest }) => {
        if (isLatest) {
          showPicked(found);
        }
      })
      .catch(() => {
        if (turn === asked) {
          showPicked(undefined);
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

    // After the frame, when the browser has already laid out the text.
    noting = setTimeout(() => {
      if (measureWidth() === width) {
        actions.followFocus();

        const line = checkHeld() ?? lineAtTop();
        const isPinned = pinned?.scroll === scrollPosition() && !(line && isDrawn());

        // A line survives a new width, which a block that it is in does not.
        pinned = isPinned ? pinned : undefined;
        held = isPinned ? undefined : line;
      } else {
        actions.followWidth();
      }
    });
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

    for (const { element } of mounted.values()) {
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

    seek(top);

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
          const passage = document.passages.values().next().value;

          forget(passage);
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

  const reportActive = (next: number) => {
    for (const { block, element } of mounted.values()) {
      if (block.page < 0) {
        element.toggleAttribute('data-active', block.index === next);
      }
    }

    if (reported !== next) {
      reported = next;
      report.active(reported);
    }
  };

  const reportChange = () => {
    const stop = chosenStop();
    const shown = currentStop();

    // A page drawn later marks itself.
    if (shown?.block !== marked?.block || shown?.row !== marked?.row) {
      marked = shown;
      markChange(mounted.values());
    } else if (fresh.length > 0) {
      markChange(fresh);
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

  const collectNeeded = (visible: Block, top: number, viewportHeight: number): Set<Block> => {
    const viewSpec = { top, height: viewportHeight, direction: scrollDirection };
    const immediate = windowBlocks(plan.blocks, viewSpec, immediateOverscan);
    const wide = windowBlocks(plan.blocks, viewSpec, overscan);
    const needed = new Set<Block>([visible]);

    for (let index = wide.first; index <= wide.last; index++) {
      const block = plan.blocks[index];

      if (!block) {
        continue;
      }

      const inImmediate = index >= immediate.first && index <= immediate.last;

      if (inImmediate || isBlockReady(block)) {
        needed.add(block);
      }
    }

    return needed;
  };

  const syncDom = (needed: Set<Block>, visible: Block, shift: number) => {
    let cursor: Element | null = null;

    for (const block of needed) {
      if (!mounted.has(key(block))) {
        attach(block);
      }

      const item = mounted.get(key(block));

      if (!item) {
        continue;
      }

      position(block, item, shift);

      if (block === visible) {
        dockHeader(visible);
        cursor = canvas.firstElementChild;
      } else {
        if (item.element !== cursor) {
          canvas.insertBefore(item.element, cursor);
        }

        cursor = item.element.nextElementSibling;
      }
    }
  };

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
    const viewportHeight = node.clientHeight;
    let top = landing.read(physicalTop, scale, maximum);
    const unchangedView = top === lastDrawnTop && viewportHeight === lastDrawnHeight;

    if (unchangedView && plan === lastDrawnPlan && !prefetcher.hasPrefetchedDocs()) {
      return;
    }

    if (top !== lastScrollTop) {
      scrollDirection = top > lastScrollTop ? 1 : -1;
      lastScrollTop = top;
    }

    if (promotePrefetchedBelow(top, viewportHeight)) {
      physicalTop = node.scrollTop;
      top = landing.read(physicalTop, scale, maximum);
    }

    const visible = dockedHeader(plan.headers, top);

    if (visible === undefined) {
      prune(new Set());
      current = -1;
      reported = -1;
      lastDrawnTop = top;
      lastDrawnHeight = viewportHeight;
      lastDrawnPlan = plan;

      return;
    }

    lastDrawnTop = top;
    lastDrawnHeight = viewportHeight;
    lastDrawnPlan = plan;

    dock.toggleAttribute('data-scrolled', top > fileStart(visible));
    const needed = collectNeeded(visible, top, viewportHeight);
    const keys = new Set(Array.from(needed, key));
    const shift = top - physicalTop;

    prefetcher.update(top, viewportHeight, scrollDirection);
    evict(needed);
    prune(keys);
    syncDom(needed, visible, shift);

    current = visible.index;
    reportChange();
    reportActive(chosen?.index ?? current);
    paint();
    placeSelected();
    prefetcher.schedule();
    noteLine();

    const near = Array.from(needed).filter(
      ({ rows, gap }) => rows !== undefined || gap !== undefined,
    );

    gaps.follow(new Set(near.map(({ index }) => index)));
  };

  const forgetHidden = () => {
    for (const [index, document] of documents.loaded) {
      if (!plan.starts.has(index) || collapsed.has(index)) {
        const passage = document.passages.values().next().value;

        forget(passage);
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

  const seekLine = (line: NonNullable<typeof held>, place = line.place): boolean => {
    const target = plan.blocks.find(({ page, rows }) => rows !== undefined && page === place.page);

    if (!target) {
      return false;
    }

    seek(target.top + place.line * rowHeight() - line.top);
    held = { ...line, place, scroll: scrollPosition() };

    return true;
  };

  /** Goes to a line of the other layout. */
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

  const arrangeCode = () => {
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
    const isStill = pinned?.scroll === scrollPosition();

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

  /** Draws a file anew after some of its unchanged code opened or closed. */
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

  /** The first line on screen of a block of code, once it is drawn. */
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

    // This match came while the pages loaded, and its place is in the diff that is drawn now.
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

  /** Continues what waits for new marks. */
  let answer: (() => void) | undefined;

  /** Closes the files that are now viewed and opens those that are not any more. */
  const mark = (next: Viewed) => {
    const earlier = viewed;

    viewed = new Set(next.viewed);
    outdated = new Set(next.changed);
    marks.set(viewed, next.parts);

    for (const { block, element } of mounted.values()) {
      if (block.page < 0) {
        showViewed(element, headerState(block.index));
      }
    }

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

    for (const { target, borderBoxSize } of entries) {
      const height = borderBoxSize[0]?.blockSize ?? target.getBoundingClientRect().height;

      if (target instanceof HTMLElement && target !== node && recordHeight(target, height)) {
        changed = true;
      }
    }

    return changed;
  };

  const redraw = () => {
    if (!signal.aborted) {
      // Before the page is drawn anew, because its old place can now belong to another page.
      settleLine();
      draw();
      settleLine();
      noteLine();
    }
  };

  /** Adds what the old version of a file tells: its last gap, and the names beside the others. */
  const learn = (index: number) => {
    checkChosen();

    const line = checkHeld();
    const anchor = anchorAtTop();
    const delta = scrollPosition() - (anchor?.top ?? 0);

    plan = makePlan();
    resize(true);
    holdPosition(anchor, delta);
    holdLine(line);
    redraw();
    drawGaps(index);
    refreshHeader(index);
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

    const line = checkHeld();
    const anchor = anchorAtTop();
    const rewrapped = checkWidth();
    const changed = recordHeights(entries) || rewrapped || isChosenResized();

    if (changed && anchor) {
      const delta = scrollPosition() - anchor.top;

      plan = makePlan();
      resize(true);
      holdPosition(anchor, delta);
    } else {
      needsResize ||= entries.some(({ target }) => target === node);
    }

    holdLine(line);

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
    lastDrawnPlan = undefined;
    lost = undefined;
    chosen = { ...picked, settling: true, scroll: node.scrollTop, viewport: node.clientHeight };
    seek(chosenTop(picked.index));
    draw();
  };

  const visit = (index: number) => {
    // A pick can arrive together with a filter that leaves its file out.
    if (plan.starts.has(index)) {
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
    const scroll = node.scrollTop;

    return () => {
      checkChosen();

      return from ? chosen === from : !chosen && node.scrollTop === scroll;
    };
  };

  /**
   * Marks lines, or takes their marks away. After marking, the next change of the file that is not
   * fully viewed becomes the current one.
   */
  const markPicked = async (
    picked: readonly Picked[],
    adding: boolean,
    stop: Stop,
    { go, isHere }: Going,
  ) => {
    const { index } = stop.block;
    const change = changeNumber(stop);

    if (marks.isViewed(picked) !== adding) {
      const answered = new Promise<void>((resolve) => {
        answer = resolve;
      });

      report.lines(picked, adding, go && isHere());
      await answered;
    }

    // The review goes on from a file that is finished.
    if (viewed.has(index)) {
      return;
    }

    const next = adding ? await marks.nextFrom(index, change) : change;

    // The reader can have gone elsewhere by now.
    if (next !== undefined && isHere()) {
      moveToChange(index, next, go && next !== change);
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

  const pressSelected = (go: boolean) => {
    const now = selected();
    const pages = now?.kind === 'code' ? now.pages : [];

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

      clear();

      if (stop) {
        await markPicked(found.picked, !marks.isViewed(found.picked), stop, { go, isHere });
      }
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

  const markStop = (stop: Stop, go: boolean) => {
    // Reading the page again here would mark lines that nobody has seen.
    if (isMissing(stop)) {
      return;
    }

    pressOnce(async (isHere) => {
      const { index } = stop.block;
      // Read before the pages load, so a press does what the button says.
      const adding = !marks.isStopViewed(stop);
      const lines = await marks.linesOf(stop);

      const isEmpty = countLines(lines) === 0;
      const isLeft = go && !adding && (marks.left(index) ?? 0) > 0;

      if (isEmpty || isLeft) {
        const next = await marks.nextFrom(index, changeNumber(stop));

        // A document does not show every line. Those that are left go with the whole file.
        if (next === undefined) {
          report.space(index);

          return;
        }

        if (isEmpty) {
          if (isHere()) {
            moveToChange(index, next, go);
          }

          return;
        }
      }

      await markPicked([pickIn(stop.block, lines)], adding, stop, { go, isHere });
    });
  };

  /** Whether some of the current change is on screen. */
  const isCurrentShown = () =>
    Array.from(mounted.values()).some(({ element, block }) => {
      const drawn = block.row ? undefined : drawnPage(block.page);
      const lines = drawn?.querySelectorAll('[data-current]') ?? [];

      return [...lines, element].some(
        (shown) => shown.hasAttribute('data-current') && isOnScreen(shown),
      );
    });

  const pressStop = (index: number, row: number, { block }: Mounted) => {
    const stop = listStops().find(
      (other) => other.block.index === index && other.block === block && other.row === row,
    );

    if (stop) {
      markStop(stop, false);
    }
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
  const pressSpace = () => {
    checkChosen();
    // A scroll just before it can have made another file the current one.
    draw();

    const index = chosen?.index ?? current;

    if (index === current || isBelow(index)) {
      report.space(index);
    } else {
      visit(index);
    }
  };

  /** Marks what is selected, or the current change. A file without changes is marked as a whole. */
  const pressPart = () => {
    if (pressing) {
      return;
    }

    if (selected()) {
      pressSelected(true);

      return;
    }

    checkChosen();
    draw();
    const stop = currentStop();

    // What is left of the file is already counted for its other diff.
    if (stop && isTurning(stop.block.index)) {
      return;
    }

    // Something besides lines can change after all of them were viewed, such as the file's mode.
    const isRead = stop !== undefined && marks.left(stop.block.index) === 0;

    if (!stop || isRead) {
      pressSpace();

      return;
    }

    if (isCurrentShown()) {
      markStop(stop, true);
    } else {
      moveToChange(stop.block.index, changeNumber(stop), true);
    }
  };

  const actions = {
    refresh,
    switchMode,
    openRows,
    openGap,
    followFocus,
    noteLine,
    turnWhole,
    learn,
    settleLine,
    arrangeCode,
    markChange,
    followWidth,
    showSelected,
    pressStop,
    pressSelected,
  };

  const observer = new ResizeObserver((entries) => {
    if (measureWidth() === width) {
      adjust(entries);
    } else {
      followWidth(entries);
    }
  });

  const scrolled = () => {
    if (measureWidth() !== width) {
      followWidth();
    }

    draw();
    resume();
  };

  node.addEventListener('scroll', scrolled, { signal });

  /** The change under the pointer, if that is on one of its lines. */
  const changeAt = ({ block, element }: Mounted, event: PointerEvent) => {
    const onLine = event.composedPath().some((item) => {
      const type = item instanceof HTMLElement ? item.dataset.lineType : undefined;

      return type?.startsWith('change-') === true;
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

  /** Makes the change under the pointer the current one. */
  const pickChange = (item: Mounted, event: PointerEvent) => {
    const stop = changeAt(item, event);

    if (stop) {
      const number = changeNumber(stop);

      moveToChange(stop.block.index, number, false);
    }
  };

  let hovered: HTMLButtonElement | undefined;

  node.addEventListener(
    'pointermove',
    (event) => {
      const { target } = event;

      if (event.buttons !== 0 || !(target instanceof Node)) {
        return;
      }

      const items = Array.from(mounted.values());
      const item = items.find(({ element }) => element.contains(target));
      const stop = item && changeAt(item, event);
      const button = stop && mounted.get(key(stop.block))?.buttons?.get(stop.row);
      const own = target instanceof Element ? target.closest('.partButton') : null;

      if (button !== hovered && own !== hovered) {
        hovered?.removeAttribute('data-hovered');
        button?.setAttribute('data-hovered', '');
        hovered = button;
      }
    },
    { signal },
  );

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

  /** Goes to the next change (1) or the previous one (-1), from the last one or from the screen. */
  const step = (direction: number) => {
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
    }
  };

  watchSpace((withShift) => {
    if (withShift) {
      pressPart();
    } else {
      pressSpace();
    }
  }, signal);

  root.inert = files.length > 0 && listed.length === 0;
  observer.observe(node);
  observer.observe(ruler.columns);
  draw();
  report.layout(drawing.layout);

  const widthObserver = new ResizeObserver(changedWidth);

  widthObserver.observe(ruler.card);
  widthObserver.observe(ruler.columns);

  return {
    toggle,
    turnWhole,
    foldAll,
    mark,
    pick,
    space: pressSpace,
    part: pressPart,
    copy,
    jump(index: number): void {
      open(index);
      visit(index);
    },
    visit,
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
    choose(next: Choice): void {
      if (!isSame(next, choice)) {
        choice = next;
        arrangeCode();
      }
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

      // A picked file that never reached the top must not pull the reader away from the one there.
      if (chosen && Math.abs(scrollPosition() - chosenTop(chosen.index)) >= 1) {
        stopSettling();
      }

      listed = next;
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

      if (picked > scrollPosition() + node.clientHeight) {
        chosen = undefined;
      }

      draw();
    },
    close(): void {
      clearTimeout(noting);
      observer.disconnect();
      widthObserver.disconnect();
      matches.set(undefined);
      controller.abort();
      prefetcher.close();
      prune(new Set());
      cache.clear();
      renderer.close();
      root.replaceChildren();
    },
  };
};
