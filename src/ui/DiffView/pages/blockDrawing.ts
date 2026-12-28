import { pixels } from '../../../kit/style/rowHeights.ts';
import type { From, Gaps } from '../gaps/gaps.ts';
import { drawGap } from '../gaps/row.ts';
import { blockKey, isGap } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import type { MatchMarks } from '../matchMarks.ts';
import type { Mounted } from '../mounted.ts';
import type { Row } from '../prose/markdown.ts';
import { renderRow } from '../prose/prose.ts';
import type { DocumentView } from '../prose/prose.ts';
import { horizontal } from '../scroll/horizontal.ts';
import type { Passage } from '../selection/passage.ts';
import type { Foreground } from './foreground.ts';
import type { PageCache } from './pageCache.ts';
import type { PagePrefetch } from './pagePrefetch.ts';
import type { Note, PageRenderer } from './pageRenderer/pageRenderer.ts';

type Key = ReturnType<typeof blockKey>;
type Diff = Parameters<Parameters<PageRenderer['mount']>[3]['notesOn']>[0];

interface Context {
  readonly node: HTMLElement;
  readonly canvas: HTMLElement;
  readonly mounted: Map<Key, Mounted>;
  readonly cache: Pick<PageCache, 'load' | 'peek'>;
  readonly renderer: Pick<PageRenderer, 'hasRendered' | 'mount' | 'release'>;
  readonly prefetcher: Pick<PagePrefetch, 'takeDoc'>;
  readonly foreground: Foreground;
  readonly gaps: Pick<Gaps, 'edgeOf' | 'headingOf' | 'partsOf'>;
  readonly documents: Pick<Documents, 'loaded'>;
  readonly matches: Pick<MatchMarks, 'drop' | 'show'>;
  /** The row that each drawn row of a document shows. */
  readonly rowNodes: WeakMap<Element, Row>;
  readonly passages: WeakMap<Element, Passage>;
  readonly wraps: () => boolean;
  /** Tells the review when the height of a block changes. */
  readonly observer: () => Pick<ResizeObserver, 'observe' | 'unobserve'>;
  readonly attachHeader: (block: Block, element: HTMLElement) => void;
  readonly notesOn: (block: Block, diff: Diff) => readonly Note[];
  readonly loadPreview: (block: Block, ending: AbortSignal) => Promise<DocumentView>;
  readonly actions: {
    /** A block has other elements, which do not show their marks yet. */
    readonly painted: (item: Mounted) => void;
    readonly dropped: (item: Mounted) => void;
    readonly loaded: (index: number, view: DocumentView) => void;
    readonly unreadable: (index: number) => void;
    readonly noteLine: () => void;
    readonly openRows: (block: Block, row: Row, from: From) => void;
    readonly openGap: (index: number, gap: number, from: From, size?: number) => void;
  };
}

/** Puts the blocks of the review on the page, and takes them away. */
export interface BlockDrawing {
  readonly attach: (block: Block, anchorElement: Element | null) => void;
  readonly fillGap: (item: Mounted) => void;
  /** Takes away all blocks except these. */
  readonly prune: (needed: ReadonlySet<Key>) => void;
}

export const blockDrawing = ({
  node,
  canvas,
  mounted,
  cache,
  renderer,
  prefetcher,
  foreground,
  gaps,
  documents,
  matches,
  rowNodes,
  passages,
  wraps,
  observer,
  attachHeader,
  notesOn,
  loadPreview,
  actions,
}: Context): BlockDrawing => {
  const pan = horizontal();

  const displayCode = (item: Mounted, block: Block, text: string) => {
    const { element } = item;

    const paint = () => {
      const shadow = element.querySelector('diffs-container')?.shadowRoot;

      item.markedFrom = undefined;
      item.markedTo = undefined;
      item.viewedMark = undefined;
      item.commentMark = undefined;
      item.stopDepths = undefined;

      if (!wraps()) {
        shadow?.querySelectorAll<HTMLElement>('pre > code').forEach((code) => {
          const side = code.hasAttribute('data-deletions') ? 'left' : 'right';

          pan(code, block.index + ':' + side, item.controller.signal);
        });
      }

      actions.painted(item);
      matches.show(item);
    };

    const status = { drawn: false };

    const drawn = () => {
      status.drawn = true;
      element.style.height = 'auto';
      observer().observe(element);
      foreground.finish(item);
    };

    // The first diff waits for the highlighter. Until it is drawn, keep the reserved height.
    item.slot = renderer.mount(element, block, text, {
      paint,
      drawn,
      notesOn: (diff) => notesOn(block, diff),
    });

    if (!status.drawn) {
      foreground.start(item);
    }
  };

  const attachLoading = (block: Block, item: Mounted) => {
    const { element } = item;
    const { index } = block;

    element.textContent = 'Reading preview…';
    element.style.height = block.height + 'px';

    const ready = prefetcher.takeDoc(index);
    const loading = ready ? Promise.resolve(ready) : loadPreview(block, item.controller.signal);

    if (!ready) {
      foreground.start(item);
    }

    loading
      .then((view) => {
        foreground.finish(item);

        if (!item.controller.signal.aborted) {
          actions.loaded(index, view);
        }
      })
      .catch(() => {
        foreground.finish(item);

        if (!item.controller.signal.aborted) {
          actions.unreadable(index);
        }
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
    actions.painted(item);

    const text = element.querySelector('.prose');
    const passage = documents.loaded.get(index)?.passages.get(row);

    const start = row.tableStart ?? row.code?.start;

    if (text instanceof HTMLElement && start !== undefined) {
      pan(text, index + ':block:' + start, item.controller.signal);
    }

    if (text && passage) {
      passages.set(text, passage);
    }

    observer().observe(element);
    matches.show(item);
  };

  const fillGap = (item: Mounted): void => {
    const { block, element } = item;

    // The old file can arrive between pointerdown and click. Keep the action the reader pressed.
    const pressed = element.querySelector('button:active');

    if (pressed) {
      requestAnimationFrame(() => {
        if (pressed.isConnected) {
          fillGap(item);
        }
      });

      return;
    }

    const { hidden } = gaps.partsOf(block.index, block.gap ?? 0);

    if (hidden) {
      const edge = gaps.edgeOf(hidden);
      const heading = edge ? undefined : gaps.headingOf(hidden);

      drawGap(element, { ...hidden, heading, edge }, (from, size) => {
        actions.openGap(block.index, hidden.gap, from, size);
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
    foreground.start(item);

    cache
      .load(block.page, item.controller.signal)
      .then((text) => {
        if (mounted.get(blockKey(block)) !== item) {
          foreground.finish(item);
        } else {
          displayCode(item, block, text);
        }
      })
      .catch(() => {
        foreground.finish(item);
        item.failed = true;
        element.classList.remove('pageLoading');
        element.textContent = 'Cannot load diff. Reload the review.';
        actions.noteLine();
      });
  };

  return {
    attach(block, anchorElement): void {
      const element = document.createElement('div');
      const item: Mounted = { element, block, controller: new AbortController() };

      mounted.set(blockKey(block), item);
      canvas.insertBefore(element, anchorElement);

      if (block.fileNotes) {
        element.className = 'page fileNotes';
        element.dataset.page = String(block.page);
        element.dataset.height = String(block.height);
        element.append(...block.fileNotes);
        observer().observe(element);

        return;
      }

      if (block.page < 0) {
        attachHeader(block, element);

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
    },
    fillGap,
    prune(needed): void {
      for (const [block, item] of mounted) {
        if (needed.has(block)) {
          continue;
        }

        if (item.element.contains(document.activeElement)) {
          node.focus({ preventScroll: true });
        }

        actions.dropped(item);
        foreground.finish(item);
        item.controller.abort();
        matches.drop(item.element);

        if (item.slot) {
          renderer.release(item.slot, item.block);
        }

        observer().unobserve(item.element);
        item.element.remove();
        mounted.delete(block);
      }
    },
  };
};
