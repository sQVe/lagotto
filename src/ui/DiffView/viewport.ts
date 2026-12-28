import { codeArranging } from './arranging/codeArranging.ts';
import { folding } from './arranging/folding.ts';
import { hiddenCode } from './arranging/hiddenCode.ts';
import { lateFiles } from './arranging/lateFiles.ts';
import { listing } from './arranging/listing.ts';
import { openFiles } from './arranging/openFiles.ts';
import { previewModes } from './arranging/previewModes.ts';
import { quietFiles } from './arranging/quietFiles.ts';
import { renewing } from './arranging/renewing.ts';
import { resizing } from './arranging/resizing.ts';
import { shownLines } from './arranging/shownLines.ts';
import { whitespaceTurning } from './arranging/whitespace.ts';
import { commentSubjects } from './comments/about.ts';
import { diffComments } from './comments/comments.ts';
import { commentPainting } from './comments/painting.ts';
import { fileAnnotations, startComments } from './comments/starting.ts';
import { writtenPage } from './comments/writtenPage.ts';
import { fileStates } from './fileHeader/fileStates.ts';
import { fileHeaders, watchHeaders } from './fileHeader/headers.ts';
import { gapStore } from './gaps/gaps.ts';
import { goOn } from './kept/goOn.ts';
import { nothingKept } from './kept/kept.ts';
import type { KeptReview } from './kept/kept.ts';
import { returnToPlace } from './kept/returnToPlace.ts';
import { seenPlace } from './kept/seenPlace.ts';
import { codeLook } from './layout/codeLook.ts';
import { columnRuler, dress } from './layout/columnRuler.ts';
import { laidOut } from './layout/laidOut.ts';
import { blockKey, placeOfPart, layout } from './layout/reviewLayout.ts';
import type { FileEntry } from './layout/reviewLayout.ts';
import { stopList } from './layout/stopList.ts';
import { textWidth } from './layout/textWidth.ts';
import { matchMarks } from './matchMarks.ts';
import type { Search } from './matchMarks.ts';
import type { Mounted } from './mounted.ts';
import { diffNames } from './names/names.ts';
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
import { paneFrame } from './paneFrame.ts';
import { changeMarks } from './partMarks/changeMarks.ts';
import { currentStop } from './partMarks/currentStop.ts';
import { partMarks } from './partMarks/partMarks.ts';
import { placeStop } from './partMarks/placeStop.ts';
import { pointedChange, watchPointer } from './partMarks/pointing.ts';
import { pressing } from './partMarks/pressing.ts';
import { selectedButtons } from './partMarks/selectedButtons.ts';
import { stopDepths } from './partMarks/stopDepths.ts';
import type { Row } from './prose/markdown.ts';
import type { Opening, Readers, Reports, ReviewPane } from './reviewPane.ts';
import { announcing } from './scroll/announcing.ts';
import { currentLine } from './scroll/currentLine.ts';
import { lineJump } from './scroll/lineJump.ts';
import { locating } from './scroll/locating.ts';
import { moving } from './scroll/moving.ts';
import { readingSpot } from './scroll/readingSpot.ts';
import type { ReadingSpot } from './scroll/readingSpot.ts';
import { scroller } from './scroll/scroller.ts';
import { settling } from './scroll/settling.ts';
import type { Passage } from './selection/passage.ts';
import { selection } from './selection/selection.ts';
import { watchSelecting } from './selectKeys.ts';
import { watchSpace } from './spaceKey.ts';

export const viewport = (
  root: HTMLElement,
  given: readonly FileEntry[],
  { page: read, base, before, after, attachments, ...old }: Readers,
  report: Reports,
  initial: Opening,
): ReviewPane => {
  const controller = new AbortController();
  const { signal } = controller;
  const { dock, node, track, canvas } = paneFrame(root, signal);

  const quiet = quietFiles(given, initial);
  const { files } = quiet;
  const { kept: older = nothingKept } = initial;

  const learned = (index: number) => {
    late.add(index);
  };

  const gaps = gapStore(files, read, old, signal, learned, older.opened);

  const cache = pageCache(gaps.read);
  const ruler = columnRuler();

  node.append(ruler.card, track);

  const look = codeLook(initial, ruler.capacity);

  dress(node, look.drawing);

  const renderer = pageRenderer(look.drawing, ruler.card);

  renderer.preload(files.map((file) => file.path));

  const { collapsed, documents } = openFiles(
    files,
    (index) => older.rendered.get(index) ?? initial.rendered,
  );

  const states = fileStates(initial);
  const order = { listed: initial.listed };
  const pageHeights = new Map<number, number>();

  const fileBoxes = fileAnnotations();

  const laid = laidOut(() =>
    layout(
      files,
      collapsed,
      pageHeights,
      documents,
      order.listed,
      look.layout(),
      gaps,
      look.rowHeight(),
      fileBoxes.current(),
    ),
  );

  const mounted = new Map<ReturnType<typeof blockKey>, Mounted>();
  const rowNodes = new WeakMap<Element, Row>();
  const passages = new WeakMap<Element, Passage>();
  const expansions = new Map<number, Set<number>>();
  const failed = new Set<number>();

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
      buttons.show();
    },
    (event) => {
      const stop = pointed.edgeAt(event);

      return stop && marks.hunkOf(stop);
    },
  );

  const { selected, clear } = selecting;
  const shown = shownLines({ files, documents, expansions, gaps, tell: report.shown });

  /** What most parts of the review work with. */
  const review = {
    root,
    node,
    dock,
    track,
    canvas,
    signal,
    aside: initial.aside === true,
    files,
    laid,
    mounted,
    documents,
    expansions,
    failed,
    collapsed,
    gaps,
    cache,
    renderer,
    look,
    rowNodes,
    passages,
    pageHeights,
    shown,
    selected,
    blocks: () => laid.plan.blocks,
    starts: () => laid.plan.starts,
    startOf: laid.startOf,
    layout: look.layout,
    rowHeight: look.rowHeight,
    drawing: () => look.drawing,
    diffOf: renderer.diffOf,
    isClosed: (index: number) => collapsed.has(index),
    clearSelection: clear,
    selectLines: selecting.selectLines,
    forgetSelection: selecting.forget,
    reportShown: shown.report,
  };

  const headers = fileHeaders({
    ...review,
    states,
    leftIn: (index) => marks.left(index),
    whitespaceOf: quiet.stateOf,
    hidesWhitespace: quiet.isHiding,
    position(block, item) {
      stage.positionHeader(block, item);
    },
    report,
    actions: {
      showSource(index) {
        modes.turnOver(index);
      },
    },
  });

  const readers = { base, before, after };

  const prefetcher = pagePrefetch({
    ...review,
    readers,
    getBlocks: review.blocks,
    isMounted: (block) => mounted.has(blockKey(block)),
    isVisibleLoading: () => visibleLoading.isBusy(),
  });

  const visibleLoading = foreground({
    prefetcher,
    settled() {
      settle.schedule();
    },
  });

  const scrolling = scroller({
    ...review,
    moved() {
      if (spot.chosen) {
        spot.chosen.scroll = scrolling.physicalScrollTop();
        spot.chosen.viewport = scrolling.viewHeight();
      }

      if (spot.lost?.scroll === scrolling.movedFrom()) {
        spot.lost.scroll = scrolling.physicalScrollTop();
      }
    },
  });

  const { load: loadPreview, ...previewing } = previews({
    ...review,
    scroller: scrolling,
    prefetcher,
    readers,
    actions: {
      added(index, view) {
        returning.openRows(index, view);
      },
      dropped(index, view) {
        selecting.forget(view);
        shown.report([index]);
      },
      refreshHeader: headers.refresh,
      refresh(index) {
        renew.refresh(index);
      },
    },
  });

  const matches = matchMarks(documents, (index) => {
    move.toMatch(index);
  });

  let searching: Search | undefined;
  const names = diffNames({ ...review, matches, selecting, report: report.named });

  const { attach, fillGap, prune } = blockDrawing({
    ...review,
    prefetcher,
    foreground: visibleLoading,
    matches: names.marks,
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
        hidden.openRows(block, row, from);
      },
      openGap(index, gap, from, size) {
        hidden.openGap(index, gap, from, size);
      },
    },
  });

  const stage = createStage({ ...review, attach });

  const spot: ReadingSpot = readingSpot({
    ...review,
    scroller: scrolling,
    topFor: (index) => reading.topFor(index),
  });

  const stops = stopList(review);
  const marks = partMarks({ ...review, stops: stops.all });
  const sought = () => spot.chosen?.goal ?? searching;

  marks.set(states.viewed, initial.parts);

  /** What the parts work with that know where the reader is. */
  const place = {
    ...review,
    ...scrolling,
    scroller: scrolling,
    spot,
    stops,
    marks,
    prune,
  };

  const depths = stopDepths(place);

  const reading = currentStop({
    ...place,
    chosen: () => spot.chosen,
    current: () => spot.current,
    searching: sought,
    rangeIn: matches.rangeIn,
    depthOf: depths.depthOf,
    isStopViewed: marks.isStopViewed,
    endOf: marks.endOf,
    isDrawn: () => heights.isDrawn(),
  });

  const changes = changeMarks({ ...place, depths, isFileViewed: states.isViewed });
  const announce = announcing({ ...place, reading, changes, report });
  let { commentKey, finishing } = initial;

  const comments = diffComments({
    ...review,
    files: given,
    saveKey: () => commentKey,
    attachments,
    report: { changed: report.commented, dropped: report.uncommented },
    place: () => {
      fileBoxes.place(comments, showFiles, draw);
      painting.place();
    },
    paint: () => {
      painting.paint();
    },
    leave: () => {
      node.focus({ preventScroll: true });
    },
    isAway: () => {
      const { activeElement } = document;

      return activeElement !== document.body && !node.contains(activeElement);
    },
  });

  const painting = commentPainting({ ...review, comments });
  const written = writtenPage({ ...review, comments, readDocument: previewing.read });
  const subjects = commentSubjects({ ...place, comments, currentStop: reading.now });

  const buttons = selectedButtons({
    ...place,
    aboutSelected: subjects.aboutSelected,
    noteName: names.note,
    depthOf: depths.depthOf,
    mark() {
      presses.pressSelected();
    },
    comment: report.pressedComment,
  });

  const width = textWidth([ruler.card, ruler.columns]);
  const heights = blockHeights({ ...review, pages: pageHeights, depths });

  const drawGaps = (index: number) => {
    hidden.drawGaps(index);
  };

  const needs = neededPages({ ...review, writtenPage: written.now, drawGaps });

  const swap = stageSwap({
    laid,
    needs,
    stage,
    prune,
    annotate: painting.annotateRows,
    writtenPage: written.now,
    actions: {
      settled() {
        late.schedule();
      },
      shown() {
        late.show();
      },
      scrolled() {
        screen.forget();
        actions.followScroll();
      },
    },
  });

  const screen = reviewDrawing({
    ...place,
    prefetcher,
    needs,
    previews: previewing,
    swap,
    announcing: announce,
    reading,
    changes,
    depths,
    buttons,
    comments: painting,
    paint: selecting.paint,
    noteLine() {
      sizes.noteLine();
    },
    leftEnd: report.passedEnd,
  });

  const settle = settling({
    ...place,
    reading,
    rangeIn: matches.rangeIn,
    heights,
    screen,
    finishSwap: swap.finish,
  });

  const sizes = resizing({
    ...place,
    isCurrentWhole: () => spot.chosen !== undefined && reading.isWhole(spot.chosen),
    width,
    heights,
    screen,
    settling: settle,
    hidden: () => hidden,
  });

  const { draw } = screen;
  const renew = renewing({ ...place, selection: selecting, headers, draw });
  const { showFiles } = renew;

  /** What the parts work with that lay the review out again. */
  const arranged = {
    ...place,
    reading,
    chosenStop: reading.chosen,
    topFor: reading.topFor,
    isDrawn: heights.isDrawn,
    isOnScreen: heights.isOnScreen,
    settling: settle,
    settleLine: settle.settle,
    waitForTop: settle.waitForTop,
    noteLine: sizes.noteLine,
    refreshHeader: headers.refresh,
    screen,
    draw,
    showFiles,
    cancelSwap: swap.cancel,
  };

  const code = codeArranging({
    ...arranged,
    ruler,
    width,
    heights,
    keepFocus(action) {
      comments.keepFocus(action);
      painting.focus();
    },
    report: report.layout,
  });

  const modes = previewModes({
    ...arranged,
    refresh: renew.refresh,
    openFile(index) {
      folds.expand(index);
    },
    holdRow: (index) => returning.holdRow(index),
  });

  const move = moving({ ...arranged, older, announcing: announce, report });

  const folds = folding({
    ...arranged,
    listed: () => order.listed,
    states,
    pick: move.pick,
    report: report.closed,
  });

  const list = listing({ ...arranged, hasFiles: files.length > 0, order, open: folds.open });

  const hidden = hiddenCode({
    ...arranged,
    drawGap: fillGap,
    refresh(index, hold) {
      renew.refresh(index, undefined, hold);
    },
    openFile: folds.expand,
  });

  const whitespaces = whitespaceTurning({ ...arranged, quiet, hidden });
  const late = lateFiles({ ...arranged, swap, redraw: sizes.redraw, hidden });

  const presses = pressing({
    ...arranged,
    report,
    selection: { now: selected, select: selecting.select, clear, read: buttons.read },
    stops: {
      ...reading,
      current: reading.now,
      ...stops,
      around: placeStop({ ...arranged, stops }),
      firstIn: (index) => stops.all()[stops.firstIn(index)],
    },
    moveTo: move.toChange,
    pastMarked: move.pastMarked,
    picked: () => spot.chosen,
    currentFile: () => spot.chosen?.index ?? spot.current,
    holdPlace: list.holdPlace,
    catchUp() {
      spot.checkChosen();
      draw();
    },
    isViewed: states.isViewed,
    isFinishing: (index) => finishing.includes(index),
    closeFinished() {
      finishing = [];
      folds.follow(states.viewed, finishing);
    },
    isTurning: whitespaces.isTurning,
    isHeldBack: announce.isHeldBack,
    pressFile: move.pressFile,
  });

  const commenting = startComments({
    ...review,
    comments,
    subjects,
    spot,
    visit: move.visit,
    once: presses.once,
    report,
    isHeldBack: announce.isHeldBack,
    putOff: report.putOff,
    goTo(top) {
      spot.stopSettling();
      scrolling.seek(top);
      draw();
    },
  });

  const actions = {
    followScroll: () => {
      if (swap.putOff()) {
        return;
      }

      if (!width.isSame()) {
        sizes.followWidth();
      }

      swap.whileScrolling(draw);
      settle.resume();
    },
  };

  const pointed = pointedChange({ mounted, stops: stops.all, depthOf: depths.depthOf });
  const observer = new ResizeObserver(sizes.follow);

  node.addEventListener('scroll', actions.followScroll, { signal, passive: true });

  watchPointer({
    ...place,
    pointed,
    light: selecting.light,
    pickFile: move.pick,
    pickStop(stop) {
      move.toChange(stop.block.index, stops.numberOf(stop), false);
    },
  });

  watchHeaders(root, signal, (index) => {
    move.pick(index);
    folds.toggle(index);
  });

  watchSelecting({ ...place, selection: selecting, reading, escaped: report.escaped });

  watchSpace(
    () => {
      // Otherwise a press right after the click would mark something else.
      if (!selecting.isPicking()) {
        presses.pressPart();
      }
    },
    { root, signal, aside: review.aside },
  );

  const locate = locating({
    ...arranged,
    places: currentLine({ ...review, stopAt: stops.at }),
    searching: sought,
    report: report.located,
  });

  const seen = seenPlace({
    ...arranged,
    lineAtTop: () => spot.checkHeld() ?? spot.lineAtTop(),
    heldLine: spot.checkHeld,
    returned: () => spot.returned,
  });

  const returning = returnToPlace({
    ...arranged,
    older,
    initial,
    showLearned: late.show,
    pin: spot.pin,
  });

  const open = (index: number) => {
    if (laid.plan.starts.has(index) && collapsed.has(index)) {
      folds.open(index);
      showFiles();
    }
  };

  const jump = lineJump({ ...arranged, list, hidden, late, move, open });

  comments.set(initial.comments);
  observer.observe(node);
  observer.observe(ruler.columns);
  list.start();
  draw();
  report.layout(look.layout());
  // The page knows how the main diff starts, but not what the area kept of its file.
  const unknown = review.aside ? order.listed : [...older.opened.keys(), ...older.rendered.keys()];

  shown.report(unknown);

  // The reader can press J before the review is back at its place.
  move.pickAgain();
  returning.start(goOn({ ...arranged, depths, move, initial }));

  return {
    toggle: folds.toggle,
    turnWhole: hidden.turnWhole,
    turnView: modes.turnOver,
    foldAll: folds.turnAll,
    mark(next): void {
      const earlier = states.viewed;

      changes.renew();
      states.mark(next);
      marks.set(states.viewed, next.parts);
      headers.refreshStates();
      finishing = review.aside ? presses.held(order.listed) : next.finishing;
      folds.follow(earlier, finishing);
      changes.show(mounted.values(), reading.now());
      buttons.show();
      presses.answer();
    },
    stay: presses.stay,
    pick: move.pick,
    turnFile: move.pressFile,
    part: presses.pressPart,
    copy: selecting.copy,
    locate,
    ...commenting,
    subject: subjects.aboutHere,
    holdPlace: list.holdPlace,
    names,
    showComments: comments.set,
    writing: written.writing,
    attaching: comments.attaching,
    write(next, page): void {
      if (next.cursor && page !== undefined) {
        written.hold(next.cursor.id, page);
      }

      comments.write(next);
      // The comment with the cursor can be far from the code on screen.
      screen.forget();
      draw();
    },
    keep(holdsCurrent): Omit<KeptReview, 'sameBase'> {
      spot.checkChosen();

      return {
        // On the way back, the place is still the one to go back to.
        place: returning.isReturning() ? older.place : seen.placeNow(holdsCurrent),
        picked: spot.chosen?.index,
        change: spot.chosen?.change,
        opened: gaps.keep(),
        ...seen.documentsNow(),
        lost: list.leftOut(),
        alone: list.leftAlone(),
      };
    },
    sayStates(next): void {
      states.say(next);
      headers.refreshStates();
    },
    ready: returning.ready,
    drawn: returning.drawn,
    findPage: written.find,
    show: announce.release,
    visit: move.visit,
    open,
    search(next): void {
      // The reader went to a match of this search, and to none of the next one.
      if (searching && next?.query !== searching.query) {
        move.leaveMatch(searching.lines[searching.row]);
      }

      searching = next;
      matches.set(next);
      mounted.forEach(matches.show);
    },
    match(): void {
      const index = searching?.lines[searching.row]?.file;

      if (index !== undefined && laid.plan.starts.has(index)) {
        open(index);
        move.toMatch(index);
      }
    },
    line: jump.toLine,
    remember: jump.remember,
    goBack: jump.goBack,
    step: move.step,
    half: move.half,
    toEnd: move.toEnd,
    first(index): void {
      move.enter(index, 'first');
    },
    last(index): void {
      move.enter(index, 'last');
    },
    choose(next): void {
      if (look.choose(next)) {
        code.arrange();
      }
    },
    saveWith(next): void {
      commentKey = next;
    },
    hide: whitespaces.turn,
    // Files and pages keep their numbers, so the reading position and the open diffs survive.
    arrange(next, leftFor): void {
      const placeBefore = seen.placeNow(false);

      list.arrange(next, { leftFor, before: placeBefore });
      returning.goBack(placeBefore, move.pick);
    },
    forgetLeft: list.forgetLeft,
    close(): void {
      sizes.close();
      needs.cancelIdle();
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
