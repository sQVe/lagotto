import { expect, test } from 'vitest';

import { laidOut } from '../layout/laidOut.ts';
import { dockedHeader, layout, locate } from '../layout/reviewLayout.ts';
import { loadDocument, textOf } from '../prose/prose.ts';
import type { DocumentView } from '../prose/prose.ts';
import { readingSpot } from '../scroll/readingSpot.ts';
import type { ReadingSpot } from '../scroll/readingSpot.ts';
import { scroller } from '../scroll/scroller.ts';
import { previewModes } from './previewModes.ts';
import { renewing } from './renewing.ts';

/** A pane that, like in a browser, is as high as its track and never scrolled past its end. */
const openPane = () => {
  const track = { style: { height: '0px' } };
  let scrollTop = 0;

  const node = {
    clientHeight: 300,
    get scrollHeight() {
      return Number.parseFloat(track.style.height);
    },
    get scrollTop() {
      scrollTop = Math.min(scrollTop, node.scrollHeight - node.clientHeight);

      return scrollTop;
    },
    set scrollTop(top) {
      scrollTop = top;
    },
  };

  // SAFETY: Only the height and the place of the scroll bar are used.
  return { node: node as HTMLElement, track: track as HTMLElement };
};

const base = Array.from({ length: 60 }, (_, line) => `Paragraph ${line}`).join('\n\n') + '\n';

const patches = [3, 29, 55].map(
  (changed) =>
    `@@ -${2 * changed - 1},5 +${2 * changed - 1},5 @@\n Paragraph ${changed - 1}\n \n-Paragraph ${changed}\n+Changed ${changed}\n \n Paragraph ${changed + 1}\n`,
);

const change = { label: 'Modified', kind: 'change', additions: 3, deletions: 3 };

/** A review of some code and then a guide that has a change on each of its pages. */
const openReview = (guidePages: number[]) => {
  const pane = openPane();
  const guide = { ...change, path: 'guide.md', first: 1, pages: guidePages, markdown: true };
  const files = [{ ...change, path: 'code.ts', first: 0, pages: [50] }, guide];

  const documents = {
    rendered: new Set<number>(),
    loaded: new Map<number, DocumentView>(),
    measured: new WeakMap(),
    estimates: new Map<number, number>(),
  };

  const laid = laidOut(() => layout(files, new Set(), new Map(), documents));
  const mounted = new Map();

  const scrolling = scroller({
    ...pane,
    laid,
    moved() {
      if (spot.chosen) {
        spot.chosen.scroll = pane.node.scrollTop;
      }
    },
  });

  const spot: ReadingSpot = readingSpot({
    ...pane,
    laid,
    mounted,
    scroller: scrolling,
    rowHeight: () => 19,
    topFor: laid.startOf,
  });

  const draw = () => {
    spot.checkChosen();
    scrolling.resize();
    spot.current = dockedHeader(laid.plan.headers, scrolling.scrollPosition())?.index ?? -1;
  };

  const { refresh } = renewing({
    laid,
    mounted,
    documents,
    rowNodes: new WeakMap(),
    isClosed: () => false,
    spot,
    scroller: scrolling,
    selection: { forget: () => undefined, retain: () => undefined },
    headers: { focusedIn: () => null, restoreFocus: () => undefined },
    prune: () => undefined,
    draw,
    reportShown: () => undefined,
  });

  const modes = previewModes({
    laid,
    documents,
    failed: new Set(),
    spot,
    layout: () => 'split',
    scrollPosition: scrolling.scrollPosition,
    forgetSelection: () => undefined,
    waitForTop: () => false,
    refresh,
    openFile: () => undefined,
    holdRow: () => false,
  });

  const scrollTo = (top: number) => {
    scrolling.seek(top);
    draw();
  };

  draw();

  const readPreview = async () => {
    const view = await loadDocument(
      1,
      guide,
      async () => base,
      async (page) => patches[page - 1] ?? '',
      new AbortController().signal,
    );

    documents.loaded.set(1, view);
  };

  return {
    modes,
    scrollTo,
    fileAtTop: () => spot.current,
    currentFile: () => spot.chosen?.index ?? spot.current,
    pageAtTop: () => laid.plan.blocks[locate(laid.plan.blocks, scrolling.scrollPosition())]?.page,
    textAtTop() {
      const row = laid.plan.blocks[locate(laid.plan.blocks, scrolling.scrollPosition())]?.row;

      return row && textOf(row);
    },
    goToPage(page: number) {
      scrollTo(laid.plan.blocks.find((block) => block.page === page)?.top ?? 0);
    },
    /** Reads the preview while its file is off the screen. */
    async readAhead() {
      await readPreview();
      refresh(1);
    },
    async finishReading() {
      await readPreview();
      modes.loaded(1);
    },
  };
};

test('keeps the last file and its change at the top while the preview is read, and after', async () => {
  const { modes, fileAtTop, textAtTop, goToPage, finishReading } = openReview([6, 6, 40]);

  goToPage(2);
  modes.turn(1, true);

  expect(fileAtTop()).toBe(1);

  await finishReading();

  expect(textAtTop()).toContain('Changed 29');
});

test('keeps the change at the top when the preview cannot be drawn', () => {
  const { modes, fileAtTop, pageAtTop, goToPage } = openReview([6, 6, 40]);

  goToPage(2);
  modes.turn(1, true);
  modes.giveUp(1);

  expect([fileAtTop(), pageAtTop()]).toEqual([1, 2]);
});

test('opens the source at the change at the top when the preview was read off the screen', async () => {
  const { modes, pageAtTop, scrollTo, goToPage, readAhead } = openReview([6, 6, 40]);

  goToPage(3);
  modes.turn(1, true);
  scrollTo(0);
  await readAhead();
  goToPage(2);
  modes.turn(1, false);

  expect(pageAtTop()).toBe(2);
});

test('keeps the last file current when its preview is too short to stay at the top', async () => {
  const { modes, fileAtTop, currentFile, goToPage, finishReading } = openReview([20]);

  goToPage(1);
  modes.turn(1, true);
  await finishReading();

  expect([fileAtTop(), currentFile()]).toEqual([0, 1]);
});

test('keeps the last file current when its source is too short to stay at the top', async () => {
  const { modes, fileAtTop, currentFile, scrollTo, finishReading } = openReview([2, 2, 2]);

  modes.turn(1, true);
  await finishReading();
  scrollTo(Number.POSITIVE_INFINITY);
  modes.turn(1, false);

  expect([fileAtTop(), currentFile()]).toEqual([0, 1]);
});
