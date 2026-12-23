import { attachHeader, dockInput, showViewed } from './fileHeader.ts';
import { lineBelow, distanceTo } from './heldLine.ts';
import type { HeldLine } from './heldLine.ts';
import { horizontal } from './horizontal.ts';
import { tabSize } from './indent.ts';
import type { Row } from './markdown.ts';
import { pageCache } from './pageCache.ts';
import { pagePrefetch } from './pagePrefetch.ts';
import { pageRenderer } from './pageRenderer.ts';
import type { DiffSlot, Drawing } from './pageRenderer.ts';
import { placeIn } from './place.ts';
import type { Layout } from './place.ts';
import { onMac } from './platform.ts';
import { loadDocument, loadPictures, renderRow, reveal } from './prose.ts';
import {
  canvasHeight,
  canvasScale,
  dockedHeader,
  fileStart,
  isPicture,
  layout,
  locate,
  scrollLanding,
  windowBlocks,
} from './reviewLayout.ts';
import type { Block, Documents, FileEntry } from './reviewLayout.ts';
import { pixels, rowHeights } from './rowHeights.ts';
import { selection } from './selection.ts';
import type { Read, Passage } from './selection.ts';
import { afterResize } from './settle.ts';
import { watchSpace } from './spaceKey.ts';
import { firstStop, isPending, markLines, rowFrom, rowTop, stopIn, stopsIn } from './stops.ts';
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
}

interface Readers {
  readonly page: Read;
  readonly base: Read;
  readonly before: Read;
  readonly after: Read;
}

/** The files that the reviewer has viewed, and those that changed since. */
interface Viewed {
  readonly viewed: readonly number[];
  readonly changed: readonly number[];
}

interface Choice {
  readonly layout: Layout | 'automatic';
  readonly wrap: boolean;
}

/** One of the changes of a file, or its first or last one once its preview has loaded. */
type Change = number | 'first' | 'last';

const isSame = (a: Choice, b: Choice) => a.layout === b.layout && a.wrap === b.wrap;

const immediateOverscan = { behind: 240, ahead: 240, maxCodeRows: 360 };
const overscan = { behind: 500, ahead: 1000, maxCodeRows: 360 };
// Zoom can lower Chromium’s canvas limit. Scale against the scroll range it actually exposes.
const canvasLimit = 30_000_000;

const key = (block: Block) => {
  if (block.loading === true) {
    return 'loading' + block.index;
  }

  const page = block.page < 0 ? -1 - block.index : block.page;

  return block.row ?? page;
};

/** An unseen card that measures whether each of two columns fits 80 characters. */
const columnRuler = () => {
  const card = document.createElement('div');
  const columns = document.createElement('div');

  card.className = 'columnRuler';
  card.append(columns);

  return { card, columns, fits: () => columns.getBoundingClientRect().width <= card.clientWidth };
};

/** Whether a page still has the height planned for it, because it is not drawn. */
const isReserved = (element: HTMLElement) => element.style.height.endsWith('px');

const cacheSize = 64;

/** The room above a change, for the lines that come before it. */
const leadLines = 3;
const lead = leadLines * rowHeights.line;

export const viewport = (
  root: HTMLElement,
  files: readonly FileEntry[],
  { page: read, base, before, after }: Readers,
  report: {
    active: (index: number) => void;
    /** A change was reached, at a line or a removed line of a file, or at 0 when it has none. */
    reached: (index: number, line: number, removed: boolean) => void;
    closed: (indices: readonly number[]) => void;
    layout: (drawn: Layout) => void;
    copying: (step: 'started' | 'failed') => void;
    /** The checkbox of a file was clicked. */
    view: (index: number) => void;
    space: (index: number) => void;
  },
  initial: Choice & Viewed & { listed: readonly number[]; rendered: boolean },
): {
  jump: (index: number) => void;
  visit: (index: number) => void;
  pick: (index: number) => void;
  /** Does what Space does. */
  space: () => void;
  step: (direction: number) => void;
  arrange: (next: readonly number[]) => void;
  choose: (next: Choice) => void;
  toggle: (index: number) => void;
  /** Closes or opens every listed file. */
  foldAll: (closed: boolean) => void;
  mark: (next: Viewed) => void;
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
  node.style.setProperty('--size-line', pixels(rowHeights.line));
  node.style.setProperty('--diffs-tab-size', String(tabSize));
  node.tabIndex = 0;
  root.replaceChildren(dock, node);
  dockInput(dock, node, signal);

  const cache = pageCache(read);
  const ruler = columnRuler();

  node.append(ruler.card);

  let choice: Choice = initial;

  const wantedDrawing = (): Drawing => {
    const { layout: wanted, wrap } = choice;
    const fitting = ruler.fits() ? 'split' : 'unified';

    return { layout: wanted === 'automatic' ? fitting : wanted, wrap };
  };

  let drawing = wantedDrawing();
  const renderer = pageRenderer(drawing);

  renderer.preload(files.map((file) => file.path));

  const heights = new Map<number, number>();
  const passages = new WeakMap<Element, Passage>();
  let { listed } = initial;

  const { paint, retain, forget, copy } = selection(
    root,
    node,
    cache.load,
    signal,
    passages,
    () => plan.pages,
    report.copying,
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

  const makePlan = () => layout(files, collapsed, heights, documents, listed, drawing.layout);
  let plan = makePlan();
  const startOf = (index: number) => plan.starts.get(index) ?? 0;
  const mounted = new Map<ReturnType<typeof key>, Mounted>();
  const canvas = document.createElement('div');

  canvas.className = 'canvas';
  node.append(canvas);

  let current = -1;
  let reported = -1;

  const headerState = (index: number) => {
    const hasHiddenEdits = documents.loaded.get(index)?.rows.some((row) => row.hidden) ?? false;

    return {
      ...actions,
      rendered: documents.rendered.has(index),
      failed: failed.has(index),
      hidden: hasHiddenEdits,
      expanded: (expansions.get(index)?.size ?? 0) > 0,
      viewed: viewed.has(index),
      changed: outdated.has(index),
      view: report.view,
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

    const expand = (first: number, last: number, upward: boolean) => {
      actions.expand(index, first, last, upward);
    };

    renderRow(element, row, expand, item.controller.signal);

    const text = element.querySelector('.prose');
    const passage = documents.loaded.get(index)?.passages.get(row);

    if (text instanceof HTMLElement && row.tableStart !== undefined) {
      pan(text, index + ':table:' + row.tableStart, item.controller.signal);
    }

    if (text && passage) {
      passages.set(text, passage);
    }

    observer.observe(element);
  };

  const attachCode = (block: Block, item: Mounted) => {
    const { element } = item;

    element.dataset.page = String(block.page);

    if (block.hunkStart === true) {
      element.classList.add('hunkStart');
    }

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
        element.classList.remove('pageLoading');
        element.textContent = 'Cannot load diff. Reload the review.';
      });
  };

  const attach = (block: Block) => {
    const element = document.createElement('div');
    const item: Mounted = { element, block, controller: new AbortController() };

    mounted.set(key(block), item);
    canvas.append(element);

    if (block.page < 0) {
      attachHeader(block, element, headerState(block.index));

      return;
    }

    element.className = 'page';

    if (block.loading === true) {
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

      if (item.slot) {
        renderer.release(item.slot, item.block);
      }

      observer.unobserve(item.element);
      item.element.remove();
      mounted.delete(block);
    }
  };

  let scale = 1;
  let maximum = 0;
  let pinned: { row: Row; scroll: number } | undefined;
  let held: (HeldLine & { readonly index: number; scroll: number }) | undefined;

  // A file near the end cannot reach the top, so the picked file stays the active one until the
  // reader scrolls away.
  let chosen:
    | {
        index: number;
        change?: Change;
        /** The line jumped to, which another layout can join with the change above it. */
        line?: number;
        /** How far below the top the header stays, when it does not go to the top. */
        below?: number;
        settling: boolean;
        scroll: number;
        viewport: number;
      }
    | undefined;

  let announced: typeof chosen;
  let marked = false;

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
  const depthOf = ({ block, row }: Stop): number => {
    const item = mounted.get(key(block));
    const drawn = drawnPage(block.page);
    const top = drawn && rowTop(drawn, drawing.layout, row);

    if (item && top !== undefined) {
      return top - item.element.getBoundingClientRect().top;
    }

    // A page that cannot load says so in its first row.
    const isMissing = item?.loading === false && !drawn;

    return isMissing ? 0 : (row + Number(block.hunkStart === true)) * rowHeights.line;
  };

  const topOf = (stop: Stop) => stop.block.top + depthOf(stop);

  /** Where to scroll for a change. The start of a file has no lines of its own above it. */
  const landingOf = (stop: Stop) => Math.max(startOf(stop.block.index), topOf(stop) - lead);

  const chosenTop = (index: number) => {
    if (chosen?.below !== undefined) {
      return startOf(index) - chosen.below;
    }

    const stop = chosenStop();

    return stop ? landingOf(stop) : startOf(index);
  };

  /** Counts from the screen again, because the file is drawn in another way. */
  const forgetChange = (index: number) => {
    if (chosen?.index === index) {
      delete chosen.change;
    }
  };

  const stopAfter = (stop: Stop) => {
    const stops = listStops();

    return stops[stops.indexOf(stop) + 1];
  };

  /** Marks the changed lines that belong to the change last jumped to. */
  const markChange = (items: Iterable<Mounted>) => {
    const stop = chosenStop();
    const next = stop && stopAfter(stop);

    for (const { block, element } of items) {
      const inside = block.index === stop?.block.index;
      const from = inside ? rowFrom(stop, block) : Infinity;
      const to = rowFrom(next, block);
      const drawn = block.row ? undefined : drawnPage(block.page);
      const changed = block.row?.changed ?? block.page >= 0;
      const whole = changed && !drawn;

      element.toggleAttribute('data-current', whole && from === 0 && to > 0);

      if (drawn) {
        markLines(drawn, drawing.layout, from, to);
      }
    }
  };

  const lineAtTop = (): typeof held => {
    const scroll = scrollPosition();
    const block = plan.blocks[locate(plan.blocks, scroll)];
    const drawn = block && drawnPage(block.page);
    const line = drawn && lineBelow(drawn, block.page, node.getBoundingClientRect().top);

    return line && { ...line, index: block.index, scroll };
  };

  // A part of a pixel can move a word to the next row, so whole pixels are not enough.
  const cardWidth = () => ruler.card.getBoundingClientRect().width;

  let width = cardWidth();
  let noting: ReturnType<typeof setTimeout> | undefined;

  /**
   * Holds the line at the top. A new width has already moved the text by the time anything can ask
   * where it was.
   */
  const noteLine = () => {
    clearTimeout(noting);

    // After the frame, when the browser has already laid out the text.
    noting = setTimeout(() => {
      if (cardWidth() === width) {
        held = checkHeld() ?? lineAtTop();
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

  /** Drops the heights of what is off screen, because another width wraps its text differently. */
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
    const start = block.page < 0 ? 0 : startOf(block.index);
    const line = checkHeld();
    const top = Math.max(start, block.top + delta);

    seek(top);

    if (block.row && pinned?.row === block.row) {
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

    // A page drawn later marks itself.
    if (stop || marked) {
      marked = stop !== undefined;
      markChange(mounted.values());
    }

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
    const isCode = block.page >= 0 && block.row === undefined && block.loading !== true;

    if (!isCode || mounted.has(key(block))) {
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
    prefetcher.schedule();
    noteLine();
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
      const match = plan.blocks.find((block) => block.row === pinned?.row);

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

  /** Moves the chosen change back once its page is drawn. */
  const settleChange = (index: number) => {
    const page = chosenStop()?.block.page;
    const element = page === undefined ? undefined : mounted.get(page)?.element;

    if (element && page !== undefined && drawnPage(page)) {
      measurePage(element);
    }

    const top = chosenTop(index);

    if (plan !== lastDrawnPlan || Math.abs(top - scrollPosition()) >= 1) {
      seek(top);
      draw();
    }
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
    } else if (chosen.change !== undefined) {
      settleChange(chosen.index);
    }
  };

  const seekLine = (line: NonNullable<typeof held>): boolean => {
    const file = files[line.index];

    if (!file) {
      return false;
    }

    const place = placeIn(file, line.place, drawing.layout);
    const target = plan.blocks.find(({ page, rows }) => rows !== undefined && page === place.page);

    if (!target) {
      return false;
    }

    seek(target.top + place.line * rowHeights.line - line.top);
    held = { ...line, place, scroll: scrollPosition() };

    return true;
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
    if (chosen && stop?.block.rows !== undefined && stop.block.file.unified) {
      chosen.line ??= stop.line;
      chosen.change = stopIn(stop.block.file, chosen.line, drawing.layout);
    }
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

    const line = checkHeld() ?? lineAtTop();
    const anchor = anchorAtTop();
    const delta = scrollPosition() - (anchor?.top ?? 0);
    const kept = Array.from(mounted).filter(([, { block }]) => block.rows === undefined);

    const stop = chosenStop();

    prune(new Set(kept.map(([id]) => id)));
    drawing = next;

    keepChange(stop);
    renderer.arrange(drawing);
    heights.clear();
    held = undefined;
    showFiles();

    if (chosen?.settling === true || !line || !seekLine(line)) {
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

  const refresh = (index: number, page?: number, pin?: Row) => {
    checkChosen();

    const anchor = pin ? plan.blocks.find((block) => block.row === pin) : anchorAtTop();
    const focused = mounted.get(-1 - index)?.element.querySelector(':focus') ?? null;
    const delta = scrollPosition() - (anchor?.top ?? 0);

    pinned = pin ? { row: pin, scroll: scrollPosition() } : undefined;
    invalidate(index);
    showFiles();

    const target = plan.blocks.find((block) => {
      const changed = !block.row || block.row.changed;

      if (!changed || block.index !== index || page === undefined) {
        return false;
      }

      return block.page === page || block.row?.editPages.includes(page - block.file.first) === true;
    });

    if (target) {
      seek(target.top);
    } else if (!holdPosition(anchor, delta) && current === index) {
      seek(startOf(index));
    }

    draw();

    restoreFocus(index, focused);
  };

  /** The page of a file that shows at the top, as another layout numbers it. */
  const pageAtTop = (index: number, target: Layout): number | undefined => {
    const block = plan.blocks[locate(plan.blocks, scrollPosition())];

    if (block?.index !== index || block.page < 0) {
      return undefined;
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

  const focusExpansion = (
    remaining: Row | undefined,
    revealed: Row | undefined,
    trigger: HTMLButtonElement,
  ) => {
    const buttons = remaining && mounted.get(remaining)?.element.querySelectorAll('button');

    const repeat = Array.from(buttons ?? []).find(
      (button) => button.textContent === trigger.textContent,
    );

    const target = repeat ?? buttons?.[0] ?? (revealed && mounted.get(revealed)?.element);

    if (target) {
      if (!(target instanceof HTMLButtonElement)) {
        target.tabIndex = -1;
      }

      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    }
  };

  const expand = (index: number, first: number, last: number, upwards: boolean) => {
    const view = documents.loaded.get(index);

    if (!view) {
      return;
    }

    const pin = upwards && index === current ? view.rows[last + 1] : undefined;

    const trigger = document.activeElement;
    const restore = trigger instanceof HTMLButtonElement && trigger.closest('.fold') !== null;

    stopSettling();
    reveal(view, first, last);
    expansions.set(index, view.expanded);
    refresh(index, undefined, pin);

    if (restore) {
      const remaining = view.visible.find(
        (row) => row.gap?.last === first - 1 || row.gap?.first === last + 1,
      );

      const revealed = view.rows[upwards ? last : first];

      focusExpansion(remaining, revealed, trigger);
    }
  };

  const foldContext = (index: number) => {
    const view = documents.loaded.get(index);

    stopSettling();
    expansions.get(index)?.clear();
    expansions.delete(index);

    if (view) {
      reveal(view, 0, -1);
    }

    refresh(index);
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

  /** Closes the files that are now viewed and opens those that are not any more. */
  const mark = (next: Viewed) => {
    const earlier = viewed;

    viewed = new Set(next.viewed);
    outdated = new Set(next.changed);

    for (const { block, element } of mounted.values()) {
      if (block.page < 0) {
        showViewed(element, headerState(block.index));
      }
    }

    const turned = [...next.viewed, ...earlier].filter(
      (index) => viewed.has(index) !== earlier.has(index),
    );

    if (turned.length > 0) {
      fold(turned, (index) => viewed.has(index));
    }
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

  const isChosenResized = () => chosen !== undefined && chosen.viewport !== node.clientHeight;

  const checkWidth = (): boolean => {
    const next = cardWidth();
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

    // A shorter review can end above the place of the line.
    if (line && chosen?.settling !== true) {
      line.scroll = scrollPosition();
      held = line;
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

  const actions = {
    refresh,
    switchMode,
    expand,
    fold: foldContext,
    settleLine,
    arrangeCode,
    markChange,
    followWidth,
  };

  const observer = new ResizeObserver((entries) => {
    if (cardWidth() === width) {
      adjust(entries);
    } else {
      followWidth(entries);
    }
  });

  const scrolled = () => {
    if (cardWidth() !== width) {
      followWidth();
    }

    draw();
    resume();
  };

  node.addEventListener('scroll', scrolled, { signal });

  const choose = (picked: { index: number; change?: Change }) => {
    lastDrawnPlan = undefined;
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

  root.addEventListener(
    'pointerdown',
    (event) => {
      const { target, button } = event;

      const opensMenu = onMac && event.ctrlKey;

      if (button === 0 && !opensMenu && target instanceof Node) {
        const item = Array.from(mounted.values()).find(({ element }) => element.contains(target));

        if (item) {
          pick(item.block.index);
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

  /** The first change below the top of the screen, or the last one above it. */
  const stopFromScreen = (direction: number) => {
    // A picked file near the end can start further down than the top of the screen.
    const start = chosen ? startOf(chosen.index) : 0;
    const top = Math.max(scrollPosition(), start);
    const below = firstStop(listStops(), (stop) => topOf(stop) < top - 1);

    return direction > 0 ? below : below - 1;
  };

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

  watchSpace(pressSpace, signal);
  root.inert = files.length > 0 && listed.length === 0;
  observer.observe(node);
  draw();
  report.layout(drawing.layout);

  const widthObserver = new ResizeObserver(changedWidth);

  widthObserver.observe(ruler.card);
  widthObserver.observe(ruler.columns);

  return {
    toggle,
    foldAll,
    mark,
    pick,
    space: pressSpace,
    copy,
    jump(index: number): void {
      if (plan.starts.has(index) && collapsed.has(index)) {
        setClosed([index], () => false);
        showFiles();
      }

      visit(index);
    },
    visit,
    step,
    choose(next: Choice): void {
      if (!isSame(next, choice)) {
        choice = next;
        arrangeCode();
      }
    },
    // Files and pages keep their numbers, so the reading position and the open diffs survive.
    arrange(next: readonly number[]): void {
      checkChosen();

      const anchor = anchorAtTop();
      const delta = scrollPosition() - (anchor?.top ?? 0);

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

      const picked = chosen ? chosenTop(chosen.index) : 0;

      if (!holdPosition(anchor, delta)) {
        seek(picked);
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
      controller.abort();
      prefetcher.close();
      prune(new Set());
      cache.clear();
      renderer.close();
      root.replaceChildren();
    },
  };
};
