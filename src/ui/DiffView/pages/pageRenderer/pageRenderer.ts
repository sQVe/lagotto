import { FileDiff, getFiletypeFromFileName, preloadHighlighter } from '@pierre/diffs';
import type { DiffLineAnnotation, FileDiffMetadata, SupportedLanguages } from '@pierre/diffs';

import { lineHeight, spaceWidth } from '../../../../kit/style/codeStyle.ts';
import type { CodeStyle } from '../../../../kit/style/codeStyle.ts';
import { pixels } from '../../../../kit/style/rowHeights.ts';
import type { Layout } from '../../layout/place.ts';
import type { Block } from '../../layout/reviewLayout.ts';
import { diffTheme, diffWorkerPool } from './diffTheme.ts';
import { indentOf, markIndents } from './indent.ts';
import { parseDiff } from './parseDiff.ts';
import { summarize } from './summary.ts';
import { wordMarks } from './wordMarks.ts';

/** An element that is drawn under a line of one version. */
export interface Note {
  readonly version: 'old' | 'new';
  readonly line: number;
  readonly element: HTMLElement;
}

export interface DiffSlot {
  readonly viewer: FileDiff<HTMLElement>;
  fileDiff?: FileDiffMetadata;
  notes: readonly Note[];
  container?: HTMLElement | undefined;
  drawn: boolean;
  /** Whether lines of its file moved, whose bands need room. */
  hasMoves: boolean;
  onRender: (container: HTMLElement) => void;
}

export interface Drawing extends CodeStyle {
  readonly layout: Layout;
  /** Whether two columns each keep only their own lines, with bands between their changes. */
  readonly connected: boolean;
  readonly wrap: boolean;
  readonly columns: number;
}

interface CachedSlot {
  readonly slot: DiffSlot;
  readonly lines: number;
}

export interface PageRenderer {
  readonly preload: (paths: readonly string[]) => void;
  readonly hasRendered: (page: number) => boolean;
  /** The diff of a page as it is drawn, or nothing when it has no lines. */
  readonly diffOf: (block: Pick<Block, 'file' | 'page'>, text: string) => FileDiffMetadata | null;
  readonly prime: (block: Block, text: string) => void;
  readonly mount: (
    node: HTMLElement,
    block: Block,
    text: string,
    callbacks: {
      readonly paint: () => void;
      readonly drawn: () => void;
      readonly notesOn: (fileDiff: FileDiffMetadata) => readonly Note[];
    },
  ) => DiffSlot | undefined;
  /** Changes what is drawn under the lines of a mounted page. */
  readonly annotate: (slot: DiffSlot, notes: readonly Note[]) => void;
  readonly release: (slot: DiffSlot, block: Block) => void;
  /** Draws every page anew in another way. Release the mounted pages first. */
  readonly arrange: (next: Drawing) => void;
  readonly close: () => void;
}

const parsedLimit = 256;
const poolLimit = 24;
const renderedLimit = 64;
const renderedLinesLimit = 3000;
const preloadLanguageLimit = 16;

let nextSession = 0;

const noop = () => undefined;

const annotationsOf = (notes: readonly Note[]): DiffLineAnnotation<HTMLElement>[] =>
  notes.map(({ version, line, element }) => ({
    side: version === 'old' ? 'deletions' : 'additions',
    lineNumber: line,
    metadata: element,
  }));

const areSame = (some: readonly Note[], others: readonly Note[]) =>
  some.length === others.length &&
  some.every(({ version, line, element }, index) => {
    const other = others[index];

    return other?.version === version && other.line === line && other.element === element;
  });

export const pageRenderer = (initial: Drawing, ruler: HTMLElement): PageRenderer => {
  let drawing = initial;
  let session = ++nextSession;
  const workerPool = diffWorkerPool();
  const probe = document.createElement('span');
  const root = probe.attachShadow({ mode: 'closed' });
  const styles = document.createElement('style');
  const column = document.createElement('div');

  styles.textContent = diffTheme.unsafeCSS;
  column.className = 'wrapProbe';
  column.dataset.overflow = 'wrap';
  root.append(styles, column);
  ruler.append(probe);

  const heights = (lines: readonly string[], columns: number) => {
    const rows = lines.map((line) => {
      const row = document.createElement('div');

      row.dataset.line = '';
      row.textContent = line.replace(/\r?\n$/u, '') || ' ';

      return row;
    });

    column.style.width = columns + 'ch';
    column.replaceChildren(...rows);
    markIndents(root, drawing.tabWidth, spaceWidth(drawing.font));

    const measured = rows.map((row) => row.offsetHeight);

    column.replaceChildren();

    return measured;
  };

  const parsed = new Map<number, FileDiffMetadata | null>();
  const rendered = new Map<number, CachedSlot>();
  const pool: DiffSlot[] = [];

  const words = wordMarks(
    (indent) => indentOf(indent, drawing.tabWidth) * spaceWidth(drawing.font),
  );

  let renderedLines = 0;

  const diffOf = (block: Pick<Block, 'file' | 'page'>, text: string): FileDiffMetadata | null => {
    const cached = parsed.get(block.page);

    if (cached !== undefined) {
      parsed.delete(block.page);
      parsed.set(block.page, cached);

      return cached;
    }

    const result = parseDiff(block, text, session, {
      layout: drawing.layout,
      columns: drawing.columns,
      heights,
    });

    parsed.set(block.page, result);

    if (parsed.size > parsedLimit) {
      const oldest = parsed.keys().next().value;

      if (oldest !== undefined) {
        parsed.delete(oldest);
      }
    }

    return result;
  };

  const recycleOrDispose = (slot: DiffSlot) => {
    if (slot.container && pool.length < poolLimit) {
      pool.push(slot);

      return;
    }

    slot.viewer.cleanUp();
  };

  const acquire = (): DiffSlot => {
    const recycled = pool.pop();

    if (recycled) {
      return recycled;
    }

    const { layout, connected, wrap, font, tabWidth } = drawing;
    const overflow = wrap ? 'wrap' : 'scroll';
    const space = spaceWidth(font);

    const slot: DiffSlot = {
      drawn: false,
      hasMoves: false,
      notes: [],
      onRender: noop,
      viewer: new FileDiff<HTMLElement>(
        {
          diffStyle: layout,
          overflow,
          ...diffTheme,
          disableFileHeader: true,
          renderAnnotation: ({ metadata }) => metadata,
          onPostRender: (container, _viewer, phase) => {
            container.toggleAttribute('data-connected', connected);
            container.toggleAttribute('data-has-moves', slot.hasMoves);

            if (wrap && phase !== 'unmount' && container.shadowRoot) {
              markIndents(container.shadowRoot, tabWidth, space);
            }

            slot.onRender(container);
          },
        },
        workerPool,
      ),
    };

    return slot;
  };

  const preload = (paths: readonly string[]) => {
    const langs = new Set<SupportedLanguages>();

    for (const path of paths) {
      const language = getFiletypeFromFileName(path);

      if (language !== 'text') {
        langs.add(language);
      }

      if (langs.size >= preloadLanguageLimit) {
        break;
      }
    }

    const list = Array.from(langs);

    preloadHighlighter({
      themes: [diffTheme.theme],
      langs: list,
      preferredHighlighter: diffTheme.preferredHighlighter,
    }).catch(() => undefined);

    workerPool?.initialize(list).catch(() => undefined);
  };

  const hasRendered = (page: number): boolean => rendered.has(page);

  const prime = (block: Block, text: string) => {
    const fileDiff = diffOf(block, text);

    if (!fileDiff) {
      return;
    }

    words.prime(fileDiff);
    workerPool?.primeDiffHighlightCache(fileDiff).catch(() => undefined);
  };

  const annotate = (slot: DiffSlot, notes: readonly Note[]) => {
    const { viewer, container, fileDiff } = slot;

    if (!container || !fileDiff) {
      return;
    }

    // A comment that another page showed meanwhile is no longer in this one.
    const isDrawn = notes.every(({ element }) => container.contains(element));

    if (isDrawn && areSame(slot.notes, notes)) {
      return;
    }

    const draw = (shown: readonly Note[]) => {
      viewer.render({ fileDiff, fileContainer: container, lineAnnotations: annotationsOf(shown) });
    };

    // Pierre remembers what it drew, and does not look whether that is still there.
    if (!isDrawn) {
      draw([]);
    }

    slot.notes = notes;
    draw(notes);
  };

  const mount: PageRenderer['mount'] = (node, block, text, { paint, drawn, notesOn }) => {
    const cached = rendered.get(block.page);

    if (cached?.slot.container) {
      rendered.delete(block.page);
      renderedLines -= cached.lines;

      cached.slot.onRender = (container) => {
        if (cached.slot.fileDiff) {
          words.show(container, cached.slot.fileDiff);
        }

        paint();
      };

      node.classList.remove('pageLoading');
      node.replaceChildren(cached.slot.container);

      if (cached.slot.fileDiff) {
        words.show(cached.slot.container, cached.slot.fileDiff);
        annotate(cached.slot, notesOn(cached.slot.fileDiff));
      }

      drawn();
      paint();

      return cached.slot;
    }

    const fileDiff = diffOf(block, text);

    if (!fileDiff) {
      node.classList.remove('pageLoading');
      node.classList.add('pageSummary');
      node.textContent = summarize(text);
      // A long summary wraps, and a short one keeps the space reserved for it.
      node.style.minHeight = pixels(lineHeight(drawing.textSize));
      drawn();

      return undefined;
    }

    const slot = acquire();
    const state = { pendingDraw: true };

    const notes = notesOn(fileDiff);
    // A page that is used again keeps its old annotations unless it gets a list, even an empty one.
    const lineAnnotations = annotationsOf(notes);

    slot.drawn = false;
    slot.hasMoves = (block.file.moves?.length ?? 0) > 0;
    slot.fileDiff = fileDiff;
    slot.notes = notes;

    slot.onRender = (container) => {
      words.show(container, fileDiff);

      if (state.pendingDraw) {
        state.pendingDraw = false;
        slot.drawn = true;
        drawn();
      }

      paint();
    };

    node.classList.remove('pageLoading');
    node.replaceChildren();

    if (slot.container) {
      const fileContainer = slot.container;

      slot.viewer.render({ fileDiff, fileContainer, containerWrapper: node, lineAnnotations });
    } else {
      slot.viewer.render({ fileDiff, containerWrapper: node, lineAnnotations });
      const container = node.querySelector('diffs-container');

      if (container instanceof HTMLElement) {
        slot.container = container;
      }
    }

    if (state.pendingDraw) {
      paint();
    }

    return slot;
  };

  const release = (slot: DiffSlot, block: Block) => {
    slot.onRender = noop;

    if (!slot.container) {
      slot.viewer.cleanUp();

      return;
    }

    words.drop(slot.container);
    slot.container.remove();

    if (!slot.drawn) {
      recycleOrDispose(slot);

      return;
    }

    const lines = block.rows ?? 1;
    const previous = rendered.get(block.page);

    if (previous) {
      rendered.delete(block.page);
      renderedLines -= previous.lines;
      recycleOrDispose(previous.slot);
    }

    rendered.set(block.page, { slot, lines });
    renderedLines += lines;

    const overLimit = () => {
      const overLines = renderedLines > renderedLinesLimit && rendered.size > 1;

      return rendered.size > renderedLimit || overLines;
    };

    while (overLimit()) {
      const oldest = rendered.entries().next().value;

      if (!oldest) {
        break;
      }

      rendered.delete(oldest[0]);
      renderedLines -= oldest[1].lines;
      recycleOrDispose(oldest[1].slot);
    }
  };

  const discard = () => {
    for (const entry of rendered.values()) {
      entry.slot.viewer.cleanUp();
    }

    for (const slot of pool) {
      slot.viewer.cleanUp();
    }

    rendered.clear();
    renderedLines = 0;
    pool.length = 0;
  };

  const arrange = (next: Drawing) => {
    discard();
    parsed.clear();
    session = ++nextSession;
    drawing = next;
  };

  const close = () => {
    probe.remove();
    discard();
    parsed.clear();
  };

  return { preload, hasRendered, diffOf, prime, mount, annotate, release, arrange, close };
};
