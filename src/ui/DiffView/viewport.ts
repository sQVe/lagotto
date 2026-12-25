import type { CommentKey } from '../../core/choices/choices.ts';
import type { Part } from '../../core/review.ts';
import { pixels, rowHeights } from '../../kit/style/rowHeights.ts';
import { codeArranging } from './arranging/codeArranging.ts';
import { hiddenCode } from './arranging/hiddenCode.ts';
import { lateFiles } from './arranging/lateFiles.ts';
import { previewModes } from './arranging/previewModes.ts';
import { quietFiles } from './arranging/quietFiles.ts';
import type { Whitespace } from './arranging/quietFiles.ts';
import { renewing } from './arranging/renewing.ts';
import { resizing } from './arranging/resizing.ts';
import { shownLines } from './arranging/shownLines.ts';
import type { Told } from './arranging/shownLines.ts';
import { whitespaceTurning } from './arranging/whitespace.ts';
import { commentSubjects } from './comments/about.ts';
import { diffComments } from './comments/comments.ts';
import type { Writing } from './comments/comments.ts';
import type { Comment } from './comments/lines.ts';
import { commentPainting } from './comments/painting.ts';
import { writtenPage } from './comments/writtenPage.ts';
import { currentLine } from './currentLine.ts';
import { dockInput } from './fileHeader/fileHeader.ts';
import { fileStates } from './fileHeader/fileStates.ts';
import type { States, Viewed } from './fileHeader/fileStates.ts';
import { fileHeaders } from './fileHeader/headers.ts';
import { gapStore } from './gaps/gaps.ts';
import type { OldReaders } from './gaps/gaps.ts';
import { nothingKept } from './kept/kept.ts';
import type { KeptReview } from './kept/kept.ts';
import { returnToPlace } from './kept/returnToPlace.ts';
import { seenPlace } from './kept/seenPlace.ts';
import { codeLook } from './layout/codeLook.ts';
import type { Choice } from './layout/codeLook.ts';
import { columnRuler, dress } from './layout/columnRuler.ts';
import { laidOut } from './layout/laidOut.ts';
import type { Layout } from './layout/place.ts';
import { blockKey as key, placeOfPart, isPicture, layout } from './layout/reviewLayout.ts';
import type { Documents, FileEntry } from './layout/reviewLayout.ts';
import { stopList } from './layout/stopList.ts';
import { isPending } from './layout/stops.ts';
import { textWidth } from './layout/textWidth.ts';
import { matchMarks } from './matchMarks.ts';
import type { Search } from './matchMarks.ts';
import type { Mounted } from './mounted.ts';
import { blockDrawing } from './pages/blockDrawing.ts';
import { blockHeights } from './pages/blockHeights.ts';
import { foreground } from './pages/foreground.ts';
import { neededPages } from './pages/neededPages.ts';
import { pageCache } from './pages/pageCache.ts';
import { pagePrefetch } from './pages/pagePrefetch.ts';
import { pageRenderer } from './pages/pageRenderer/pageRenderer.ts';
import { previews } from './pages/previews.ts';
import { reviewDrawing } from './pages/reviewDrawing.ts';
import { createStage } from './pages/stage.ts';
import { stageSwap } from './pages/stageSwap.ts';
import { changeMarks } from './partMarks/changeMarks.ts';
import { currentStop } from './partMarks/currentStop.ts';
import type { Change } from './partMarks/currentStop.ts';
import { partMarks } from './partMarks/partMarks.ts';
import type { Picked } from './partMarks/partMarks.ts';
import { pointedChange, watchPointer } from './partMarks/pointing.ts';
import { pressing } from './partMarks/pressing.ts';
import { selectedButtons } from './partMarks/selectedButtons.ts';
import { stopDepths } from './partMarks/stopDepths.ts';
import type { Row } from './prose/markdown.ts';
import { announcing } from './scroll/announcing.ts';
import { readingSpot } from './scroll/readingSpot.ts';
import type { ReadingSpot, TopPlace } from './scroll/readingSpot.ts';
import { scroller } from './scroll/scroller.ts';
import { settling } from './scroll/settling.ts';
import type { Read } from './selection/copiedText.ts';
import type { Passage } from './selection/passage.ts';
import { selection } from './selection/selection.ts';
import { watchSpace } from './spaceKey.ts';

interface Readers extends OldReaders {
  readonly page: Read;
  readonly base: Read;
  readonly before: Read;
  readonly after: Read;
}

/** What the reviewer has viewed. */
interface Marked extends Viewed {
  readonly parts: readonly (typeof Part.Type)[];
}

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
    Marked &
    Whitespace &
    States & {
      readonly listed: readonly number[];
      readonly rendered: boolean;
      readonly comments: readonly Comment[];
      readonly commentKey: typeof CommentKey.Type;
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
  sayStates: (next: States) => void;
  toggle: (index: number) => void;
  /** Shows all code of a file, or hides the unchanged code again. */
  turnWhole: (index: number) => void;
  foldAll: (closed: boolean) => void;
  mark: (next: Marked) => void;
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

  const quiet = quietFiles(given, initial);
  const { files } = quiet;
  const { kept: older = nothingKept } = initial;

  const gaps = gapStore(
    files,
    read,
    old,
    signal,
    (index) => {
      late.add(index);
    },
    older.opened,
  );

  const cache = pageCache(gaps.read);
  const ruler = columnRuler();

  node.append(ruler.card);

  let { commentKey } = initial;
  const look = codeLook(initial, ruler.fits);

  dress(node, look.drawing);

  const renderer = pageRenderer(look.drawing);

  renderer.preload(files.map((file) => file.path));

  const pageHeights = new Map<number, number>();
  const passages = new WeakMap<Element, Passage>();
  let { listed } = initial;

  const selecting = selection(
    root,
    node,
    cache.load,
    signal,
    passages,
    (element) => rowNodes.get(element),
    () => laid.plan.pages,
    (part) => placeOfPart(laid.plan.blocks, part),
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

  const { paint, select, isPicking, selected, clear } = selecting;
  const collapsed = new Set<number>();
  const states = fileStates(initial);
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
    layout(files, collapsed, pageHeights, documents, listed, look.layout(), gaps, look.rowHeight());

  const laid = laidOut(makePlan);
  const { startOf } = laid;
  const mounted = new Map<ReturnType<typeof key>, Mounted>();
  const track = document.createElement('div');
  const canvas = document.createElement('div');

  track.className = 'track';
  canvas.className = 'canvas';
  node.append(track);

  const shown = shownLines({ documents, expansions, gaps, tell: report.shown });
  const { report: reportShown } = shown;

  const headers = fileHeaders({
    mounted,
    documents,
    failed,
    states,
    shown,
    leftIn: (index) => marks.left(index),
    whitespaceOf: quiet.stateOf,
    position(block, item) {
      stage.positionHeader(block, item);
    },
    report,
    actions: {
      switchMode(index, rich) {
        modes.turn(index, rich);
      },
      turnWhole(index) {
        hidden.turnWhole(index);
      },
    },
  });

  const prefetcher = pagePrefetch({
    signal,
    cache,
    renderer,
    documents,
    expansions,
    failed,
    readers: { base, before, after },
    getBlocks: () => laid.plan.blocks,
    isMounted: (block) => mounted.has(key(block)),
    isVisibleLoading: () => visibleLoading.isBusy(),
  });

  const visibleLoading = foreground({
    prefetcher,
    settled() {
      settle.schedule();
    },
  });

  const scrolling = scroller({
    node,
    track,
    laid,
    moved() {
      if (spot.chosen) {
        spot.chosen.scroll = scrolling.physicalScrollTop();
        spot.chosen.viewport = scrolling.viewHeight();
      }
    },
  });

  const { scrollPosition, seek } = scrolling;

  const { load: loadPreview, ...previewing } = previews({
    signal,
    laid,
    scroller: scrolling,
    cache,
    prefetcher,
    documents,
    expansions,
    readers: { base, before, after },
    actions: {
      added(index, view) {
        returning.openRows(index, view);
      },
      dropped(index, view) {
        selecting.forget(view);
        reportShown([index]);
      },
      refreshHeader: headers.refresh,
      refresh(index) {
        renew.refresh(index);
      },
    },
  });

  const matches = matchMarks((index) => documents.loaded.get(index)?.visible ?? []);

  const { attach, fillGap, prune } = blockDrawing({
    node,
    canvas,
    mounted,
    cache,
    renderer,
    prefetcher,
    foreground: visibleLoading,
    gaps,
    documents,
    matches,
    rowNodes,
    passages,
    wraps: () => look.drawing.wrap,
    observer: () => observer,
    attachHeader: headers.attach,
    notesOn: (block, diff) => painting.notesOn(block, diff),
    loadPreview,
    actions: {
      painted(item) {
        screen.painted(item);
      },
      dropped(item) {
        screen.dropped(item);
      },
      loaded(index, view) {
        documents.loaded.set(index, view);
        returning.openRows(index, view);
        modes.loaded(index);
      },
      unreadable(index) {
        modes.giveUp(index);
      },
      noteLine() {
        sizes.noteLine();
      },
      openRows(block, row, from) {
        actions.openRows(block, row, from);
      },
      openGap(index, gap, from) {
        actions.openGap(index, gap, from);
      },
    },
  });

  const stage = createStage({
    node,
    dock,
    track,
    canvas,
    mounted,
    isClosed: (index) => collapsed.has(index),
    attach,
  });

  let searching: Search | undefined;

  const spot: ReadingSpot = readingSpot({
    node,
    laid,
    mounted,
    scroller: scrolling,
    rowHeight: look.rowHeight,
    topFor: (index) => reading.topFor(index),
  });

  const { checkChosen, stopSettling, forgetChange, checkHeld, lineAtTop, anchorAtTop } = spot;
  const { holdPosition, pin, seekLine } = spot;

  const stops = stopList({
    blocks: () => laid.plan.blocks,
    startOf,
    layout: look.layout,
  });

  const marks = partMarks({
    diffOf: renderer.diffOf,
    documents,
    cache,
    blocks: () => laid.plan.blocks,
    stops: stops.all,
    layout: look.layout,
  });

  marks.set(states.viewed, initial.parts);

  const comments = diffComments({
    layout: look.layout,
    saveKey: () => commentKey,
    report: { changed: report.commented, dropped: report.uncommented },
    place: () => {
      actions.placeComments();
    },
    paint: () => {
      actions.paintComments();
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

  const depths = stopDepths({
    mounted,
    stops,
    drawing: () => look.drawing,
    rowHeight: look.rowHeight,
    isDrawing: scrolling.isDrawing,
  });

  const reading = currentStop({
    stops,
    mounted,
    blocks: () => laid.plan.blocks,
    startOf,
    layout: look.layout,
    chosen: () => spot.chosen,
    current: () => spot.current,
    searching: () => searching,
    rangeIn: matches.rangeIn,
    depthOf: depths.depthOf,
    rowHeight: look.rowHeight,
    scrollPosition,
    viewHeight: scrolling.viewHeight,
    isStopViewed: marks.isStopViewed,
  });

  const places = currentLine({
    files,
    documents,
    cache,
    diffOf: renderer.diffOf,
    blocks: () => laid.plan.blocks,
    layout: look.layout,
    stopAt: stops.at,
  });

  const changes = changeMarks({
    mounted,
    marks,
    stops,
    depths,
    layout: look.layout,
    isFileViewed: states.isViewed,
    isDrawing: scrolling.isDrawing,
  });

  const announce = announcing({ root, mounted, spot, reading, changes, report });

  const painting = commentPainting({
    comments,
    mounted,
    blocks: () => laid.plan.blocks,
    documents,
    gaps,
    renderer,
  });

  const { aboutSelected, aboutCurrent, pageOf } = commentSubjects({
    comments,
    blocks: () => laid.plan.blocks,
    documents,
    gaps,
    cache,
    diffOf: renderer.diffOf,
    marks,
    layout: look.layout,
    selected,
    currentStop: reading.now,
    isClosed: (index) => collapsed.has(index),
  });

  const buttons = selectedButtons({
    node,
    canvas,
    signal,
    mounted,
    marks,
    selected,
    aboutSelected,
    depthOf: depths.depthOf,
    rowHeight: look.rowHeight,
    scrollPosition,
    physicalScrollTop: scrolling.physicalScrollTop,
    mark() {
      actions.pressSelected();
    },
    comment() {
      actions.comment();
    },
  });

  const width = textWidth([ruler.card, ruler.columns]);

  const heights = blockHeights({
    node,
    mounted,
    pages: pageHeights,
    documents,
    rowNodes,
    depths,
  });

  const needs = neededPages({
    signal,
    laid,
    mounted,
    cache,
    renderer,
    gaps,
    writtenPage: () => written.now(),
  });

  const swap = stageSwap({
    laid,
    needs,
    stage,
    prune,
    annotate: painting.annotateRows,
    writtenPage: () => written.now(),
    actions: {
      settled() {
        late.schedule();
      },
      shown() {
        late.show();
      },
      scrolled() {
        actions.scrolled();
      },
    },
  });

  const screen = reviewDrawing({
    node,
    dock,
    signal,
    laid,
    mounted,
    scroller: scrolling,
    spot,
    prefetcher,
    needs,
    previews: previewing,
    swap,
    prune,
    announcing: announce,
    reading,
    changes,
    depths,
    buttons,
    comments: painting,
    paint,
    noteLine() {
      sizes.noteLine();
    },
    leftEnd: report.passedEnd,
  });

  const { draw } = screen;

  const settle = settling({
    signal,
    laid,
    mounted,
    scroller: scrolling,
    spot,
    reading,
    rangeIn: matches.rangeIn,
    heights,
    screen,
    finishSwap: swap.finish,
  });

  const sizes = resizing({
    node,
    signal,
    laid,
    scroller: scrolling,
    spot,
    width,
    heights,
    screen,
    settling: settle,
    hidden: () => hidden,
  });

  const renew = renewing({
    laid,
    mounted,
    documents,
    rowNodes,
    isClosed: (index) => collapsed.has(index),
    spot,
    scroller: scrolling,
    selection: selecting,
    headers,
    prune,
    draw,
    reportShown,
  });

  const { showFiles } = renew;

  const rebuild = (anchor: number, delta: number) => {
    swap.cancel();
    showFiles();
    seek(startOf(anchor) + delta);

    draw();
  };

  const code = codeArranging({
    node,
    signal,
    ruler,
    files,
    look,
    mounted,
    spot,
    scroller: scrolling,
    settling: settle,
    chosenStop: reading.chosen,
    renderer,
    prune,
    pageHeights,
    width,
    heights,
    showFiles,
    draw,
    keepFocus(action) {
      comments.keepFocus(action);
      painting.focus();
    },
    report: report.layout,
  });

  const modes = previewModes({
    laid,
    documents,
    failed,
    spot,
    layout: look.layout,
    scrollPosition,
    forgetSelection: selecting.forget,
    waitForTop: settle.waitForTop,
    refresh: renew.refresh,
    holdRow: (index) => returning.holdRow(index),
  });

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

  const hidden = hiddenCode({
    node,
    laid,
    mounted,
    gaps,
    documents,
    expansions,
    shown,
    spot,
    scroller: scrolling,
    isDrawn: heights.isDrawn,
    draw,
    drawGap: fillGap,
    refreshHeader: headers.refresh,
    showFiles,
    refresh(index, hold) {
      renew.refresh(index, undefined, hold);
    },
    openFile(index) {
      if (collapsed.has(index)) {
        setClosed([index], () => false);
      }
    },
  });

  const whitespaces = whitespaceTurning({
    quiet,
    laid,
    mounted,
    gaps,
    stops,
    chosenStop: reading.chosen,
    shown,
    hidden,
    spot,
    scroller: scrolling,
    layout: look.layout,
    waitForTop: settle.waitForTop,
    clearSelection: clear,
    showFiles,
    draw,
    settleLine: settle.settle,
    noteLine: sizes.noteLine,
    refreshHeader: headers.refresh,
  });

  /** Opens a file that is now alone in the diff, because the page would be empty below its header. */
  const openAlone = (wasListed: readonly number[]) => {
    const only = listed.length === 1 ? listed[0] : undefined;
    const wasAlone = wasListed.length === 1 && wasListed[0] === only;

    if (only !== undefined && !wasAlone && collapsed.has(only)) {
      setClosed([only], () => false);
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

    return isAlone ? only : spot.current;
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

    const offset = indices.includes(spot.current) ? 0 : scrollPosition() - startOf(kept);
    // Without the gap below a closed file, the same offset can be in the next file.
    const furthest = collapsed.has(kept) ? rowHeights.fileHeader - 1 : offset;

    rebuild(kept, Math.min(offset, furthest));
  };

  const toggle = (index: number) => {
    fold([index], (other) => !collapsed.has(other));
  };

  const sayStates = (next: States) => {
    states.say(next);
    headers.refreshStates();
  };

  const mark = (next: Marked) => {
    const earlier = states.viewed;

    changes.renew();
    states.mark(next);
    marks.set(states.viewed, next.parts);
    headers.refreshStates();

    // A file that the reader opened or closed already stays as it is, also where it is scrolled.
    const turned = [...next.viewed, ...earlier].filter((index) => {
      const isViewed = states.isViewed(index);

      return isViewed !== earlier.has(index) && isViewed !== collapsed.has(index);
    });

    if (turned.length > 0) {
      fold(turned, states.isViewed);
    }

    changes.show(mounted.values(), reading.now());
    buttons.show();
    presses.answer();
  };

  const late = lateFiles({
    signal,
    laid,
    mounted,
    scroller: scrolling,
    spot,
    swap,
    redraw: sizes.redraw,
    hidden,
    refreshHeader: headers.refresh,
    reportShown,
  });

  const isStartSeen = (index: number) => {
    const depth = startOf(index) - scrollPosition();

    return depth >= 0 && depth < node.clientHeight;
  };

  const pickedInView = () =>
    spot.chosen && isStartSeen(spot.chosen.index) ? spot.chosen.index : undefined;

  /** The files above a picked one can go elsewhere, and take what is on screen with them. */
  const keepSeen = (seen: number | undefined) => {
    if (seen !== undefined && spot.chosen?.index === seen && !isStartSeen(seen)) {
      seek(reading.topFor(seen));
      spot.lost = undefined;
    }
  };

  const placeAtTop = (): TopPlace => {
    if (spot.lost?.scroll === node.scrollTop) {
      return spot.lost;
    }

    const anchor = anchorAtTop();

    return { anchor, delta: scrollPosition() - (anchor?.top ?? 0), order: listed };
  };

  /** The file to show in a place whose own file is left out: the next one, or else the last. */
  const nextListed = ({ anchor, order }: TopPlace) => {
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
    swap.cancel();
    screen.forget();
    spot.lost = undefined;

    spot.chosen = {
      ...picked,
      settling: true,
      scroll: node.scrollTop,
      viewport: node.clientHeight,
    };

    seek(reading.topFor(picked.index));
    draw();
  };

  const visit = (index: number) => {
    // A pick can arrive together with a filter that leaves its file out.
    if (laid.plan.starts.has(index)) {
      // With a selection left behind, nobody could tell what Space marks.
      clear();
      choose({ index });
    }
  };

  const open = (index: number) => {
    if (laid.plan.starts.has(index) && collapsed.has(index)) {
      setClosed([index], () => false);
      showFiles();
    }
  };

  /** Makes a file the current one without going there. */
  const pick = (index: number) => {
    checkChosen();

    if (!laid.plan.starts.has(index)) {
      return;
    }

    if (spot.chosen?.index !== index) {
      spot.chosen = { index, settling: false, scroll: node.scrollTop, viewport: node.clientHeight };
    }

    announce.tellChange();
    announce.tellFile(index);
  };

  /** Goes to a change of the file, or only makes it the current one. */
  const moveToChange = (index: number, change: number, go: boolean) => {
    if (go) {
      choose({ index, change });
      settle.settle();

      return;
    }

    const scroll = node.scrollTop;

    spot.chosen = { index, change, settling: false, scroll, viewport: node.clientHeight };
    announce.passOver();
    announce.tellChange();
  };

  /** Remembers where the reader is. Tells later whether they are still there. */
  const holdPlace = (): (() => boolean) => {
    checkChosen();
    const from = spot.chosen;
    const scroll = node.scrollTop - rearranged;

    return () => {
      checkChosen();

      return from ? spot.chosen === from : !spot.chosen && node.scrollTop - rearranged === scroll;
    };
  };

  const comment = () => {
    if (announce.isHeldBack()) {
      return;
    }

    presses.once(async (isHere) => {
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

  /** Closes or opens every listed file, and keeps the header of the current one where it is. */
  const foldAll = (closed: boolean) => {
    checkChosen();

    const turned = listed.filter((index) => collapsed.has(index) !== closed);
    const index = spot.chosen?.index ?? spot.current;
    const isTurned = turned.includes(index);
    const keepsLines = index === spot.current && !isTurned;
    const isAway = index !== spot.current && !isBelow(index);

    if (turned.length === 0) {
      return;
    }

    pick(index);

    // The reader can be far below the header of a file that stays as it is.
    if (!spot.chosen || keepsLines || isAway) {
      fold(turned, () => closed, spot.current);

      return;
    }

    stopSettling();

    if (isTurned) {
      forgetChange(index);
    }

    spot.chosen.below = Math.max(0, startOf(index) - scrollPosition());
    spot.chosen.settling = true;
    setClosed(turned, () => closed);
    showFiles();
    seek(reading.topFor(index));
    draw();
  };

  /** A file picked with its checkbox above can be off screen. The reader has to see it first. */
  const pressFile = () => {
    if (announce.isHeldBack()) {
      return;
    }

    checkChosen();
    // A scroll just before it can have made another file the current one.
    draw();

    const index = spot.chosen?.index ?? spot.current;

    if (index === spot.current || isBelow(index)) {
      report.turned(index);
    } else {
      visit(index);
    }
  };

  const presses = pressing({
    marks,
    mounted,
    blocks: () => laid.plan.blocks,
    report,
    selection: { now: selected, select, clear, read: buttons.read },
    stops: {
      chosen: reading.chosen,
      match: reading.match,
      current: reading.now,
      after: stops.after,
      at: stops.at,
      firstIn: (index) => stops.all()[stops.firstIn(index)],
      numberOf: stops.numberOf,
    },
    moveTo: moveToChange,
    picked: () => spot.chosen,
    currentFile: () => spot.chosen?.index ?? spot.current,
    holdPlace,
    catchUp() {
      checkChosen();
      draw();
    },
    isViewed: states.isViewed,
    isClosed: (index) => collapsed.has(index),
    isTurning: whitespaces.isTurning,
    isOnScreen: heights.isOnScreen,
    isHeldBack: announce.isHeldBack,
    pressFile,
  });

  const { pressPart } = presses;
  const pointed = pointedChange({ mounted, stops: stops.all, depthOf: depths.depthOf });

  const scrolled = () => {
    if (swap.putOff()) {
      return;
    }

    if (!width.isSame()) {
      sizes.followWidth();
    }

    swap.whileScrolling(draw);
    settle.resume();
  };

  const actions = {
    edgeAt: pointed.edgeAt,
    openRows: hidden.openRows,
    openGap: hidden.openGap,
    paintComments: painting.paint,
    placeComments: painting.place,
    comment,
    showSelected: buttons.show,
    pressSelected: presses.pressSelected,
    scrolled,
  };

  const observer = new ResizeObserver(sizes.follow);

  node.addEventListener('scroll', scrolled, { signal, passive: true });

  watchPointer({
    root,
    node,
    signal,
    mounted,
    pointed,
    marks,
    light: selecting.light,
    pickFile: pick,
    pickStop(stop) {
      moveToChange(stop.block.index, stops.numberOf(stop), false);
    },
  });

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
    if (laid.plan.starts.has(index)) {
      clear();
      choose({ index, change });
      settle.settle();
    }
  };

  /** Goes to the next change (1) or the previous one (-1), from the last one or from the screen. */
  const step = (direction: 1 | -1) => {
    clear();
    checkChosen();

    const all = stops.all();
    const last = reading.chosen();
    const end = direction > 0 ? 'first' : 'last';

    // Its other changes are not known yet, and going on would pass them by.
    if (last && isPending(last) && spot.chosen?.change === end) {
      return;
    }

    const place = last ? all.indexOf(last) + direction : reading.fromScreen(direction);
    const stop = all[place];

    if (stop) {
      const { index } = stop.block;
      const change = isPending(stop) ? end : place - stops.firstIn(index);

      choose({ index, change });
      settle.settle();
    } else {
      report.passed(spot.chosen?.index ?? spot.current, direction);
    }
  };

  /** The line of the match last jumped to. A removed one has no line, only its change. */
  const matchedLine = () => {
    const match = reading.matchPlace() && searching?.lines[searching.row];

    return match && match.kind !== 'removed' ? { index: match.file, line: match.line } : undefined;
  };

  const locateReader = (wanted: number) => {
    checkChosen();
    // A scroll just before it can have made another file the current one.
    draw();

    const stop = reading.now();
    const near = stop?.block.index ?? spot.chosen?.index ?? spot.current;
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

  const written = writtenPage({
    comments,
    signal,
    files,
    documents,
    gaps,
    cache,
    diffOf: renderer.diffOf,
    mounted,
    blocks: () => laid.plan.blocks,
    layout: look.layout,
    readDocument: previewing.read,
  });

  const { placeNow, documentsNow } = seenPlace({
    node,
    files,
    failed,
    documents,
    mounted,
    cache,
    blocks: () => laid.plan.blocks,
    starts: () => laid.plan.starts,
    layout: look.layout,
    scrollPosition,
    lineAtTop: () => checkHeld() ?? lineAtTop(),
    isOnScreen: heights.isOnScreen,
  });

  const returning = returnToPlace({
    older,
    signal,
    files,
    gaps,
    cache,
    documents,
    expansions,
    collapsed,
    mounted,
    blocks: () => laid.plan.blocks,
    starts: () => laid.plan.starts,
    layout: look.layout,
    scrollPosition,
    isOnScreen: heights.isOnScreen,
    isDrawn: heights.isDrawn,
    goTo(top) {
      seek(top);
      draw();
    },
    goToLine(line, start) {
      seekLine({ ...line, scroll: 0 }, line.place, start);
      draw();
      settle.settle();
    },
    showLearned: late.show,
    pin,
  });

  const keep = (): Omit<KeptReview, 'sameBase'> => {
    checkChosen();

    return {
      // On the way back, the place is still the one to go back to.
      place: returning.isReturning() ? older.place : placeNow(),
      picked: spot.chosen?.index === spot.current ? undefined : spot.chosen?.index,
      opened: gaps.keep(),
      ...documentsNow(),
    };
  };

  comments.set(initial.comments);
  root.inert = files.length > 0 && listed.length === 0;
  observer.observe(node);
  observer.observe(ruler.columns);
  const seenBefore = older.place ? listed : [];

  openAlone(seenBefore);
  draw();
  report.layout(look.layout());

  reportShown(older.opened.keys());

  returning.start(() => {
    if (older.picked !== undefined) {
      pick(older.picked);
    }
  });

  return {
    toggle,
    turnWhole: hidden.turnWhole,
    foldAll,
    mark,
    pick,
    turnFile: pressFile,
    part: pressPart,
    copy: selecting.copy,
    locate: locateReader,
    comment,
    showComments: comments.set,
    writing: written.writing,
    write(next: Writing, page?: ReturnType<typeof key>): void {
      if (next.cursor && page !== undefined) {
        written.hold(next.cursor.id, page);
      }

      comments.write(next);
      // The comment with the cursor can be far from the code on screen.
      screen.forget();
      draw();
    },
    keep,
    sayStates,
    ready: returning.ready,
    findPage: written.find,
    show: announce.release,
    visit,
    open,
    search(next: Search | undefined): void {
      // The line on screen stays where it is once the search ends.
      if (!next && spot.chosen?.match) {
        stopSettling();
        delete spot.chosen.match;
      }

      searching = next;
      matches.set(next);
      mounted.forEach(matches.show);
    },
    match(): void {
      const index = searching?.lines[searching.row]?.file;

      if (index !== undefined && laid.plan.starts.has(index)) {
        open(index);
        choose({ index, match: 'found' });
        settle.settle();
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
      if (look.choose(next)) {
        code.arrange();
      }
    },
    saveWith(next: typeof CommentKey.Type): void {
      commentKey = next;
    },
    hide: whitespaces.turn,
    // Files and pages keep their numbers, so the reading position and the open diffs survive.
    arrange(next: readonly number[]): void {
      checkChosen();

      const place = placeAtTop();
      const scroll = node.scrollTop;

      // A picked file that never reached the top must not pull the reader away from the one there.
      if (spot.chosen && Math.abs(scrollPosition() - reading.topFor(spot.chosen.index)) >= 1) {
        stopSettling();
      }

      const seen = pickedInView();
      const wasListed = listed;

      listed = next;
      openAlone(wasListed);

      root.inert = files.length > 0 && listed.length === 0;

      showFiles();

      if (spot.chosen && !laid.plan.starts.has(spot.chosen.index)) {
        spot.chosen = undefined;
      }

      const picked = reading.topFor(spot.chosen?.index ?? nextListed(place));

      spot.lost = undefined;

      if (!holdPosition(place.anchor, place.delta)) {
        seek(picked);
        spot.lost = place.anchor && { ...place, scroll: node.scrollTop };
      }

      keepSeen(seen);

      if (picked > scrollPosition() + node.clientHeight) {
        spot.chosen = undefined;
      }

      rearranged += node.scrollTop - scroll;
      draw();
    },
    close(): void {
      sizes.close();
      needs.close();

      late.close();
      swap.cancel();
      screen.close();
      observer.disconnect();
      code.close();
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
