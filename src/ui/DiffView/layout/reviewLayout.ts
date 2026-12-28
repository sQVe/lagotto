import { rowHeights } from '../../../kit/style/rowHeights.ts';
import type { Gaps, OpenedPage } from '../gaps/gaps.ts';
import type { Row } from '../prose/markdown.ts';
import type { DocumentView } from '../prose/prose.ts';
import { pagesIn } from './place.ts';
import type { Layout, PagedFile } from './place.ts';

interface ScrollLanding {
  record: (physical: number, logical: number) => void;
  read: (physical: number, scale: number, maximum: number) => number;
}

interface Lines {
  readonly additions: number;
  readonly deletions: number;
}

export interface FileEntry extends PagedFile {
  readonly path: string;
  /** The path as the header shows it, when that differs. */
  readonly shownPath?: string;
  readonly label: string;
  /** What the label says besides the status, such as the old name. */
  readonly note?: string;
  readonly kind: string;
  readonly additions: number;
  readonly deletions: number;
  readonly closed?: boolean;
  readonly markdown?: boolean;
  /** Text that draws a picture. */
  readonly image?: boolean;
  /** A picture without readable source. */
  readonly picture?: boolean;
  /** Whether it has no changes, so that nobody can view, move or comment on it. */
  readonly unchanged?: boolean;
  /** What the whole review shows of it, while only its edits since an earlier load are here. */
  readonly inWhole?:
    | 'same'
    | 'none'
    | (Lines & { readonly isEdited: boolean; readonly quiet?: Lines });
}

export interface Block {
  top: number;
  height: number;
  file: FileEntry;
  index: number;
  /**
   * Negative for a header. A document row names its page in two columns, whatever is drawn. A row of
   * hidden lines names the page beside it.
   */
  page: number;
  /** How many rows of code to expect. A row of hidden lines has none. */
  rows?: number;
  row?: Row;
  fileNotes?: readonly HTMLElement[];
  loading?: boolean;
  groupStart?: boolean;
  /** Which gap of the file this row of hidden lines, or this page of opened lines, belongs to. */
  gap?: number;
  /** The new line that a page of opened lines starts with. */
  next?: number;
  codeContinuation?: boolean;
}

export interface Documents {
  rendered: Set<number>;
  loaded: Map<number, DocumentView>;
  measured: WeakMap<Row, number>;
  estimates: Map<number, number>;
}

export interface Plan {
  blocks: Block[];
  headers: Block[];
  starts: Map<number, number>;
  /** The pages drawn as code, down the screen. Only these can be selected and copied. */
  pages: number[];
  top: number;
}

// Headers use -1 and Git pages start at zero.
const firstNotePage = -2;
const previewMin = 64;
const previewMax = 800;
const proseLine = 26;
const paragraphHeight = 48;

const continuesCode = (row: Row, previous?: Row): boolean => {
  const afterCode = previous?.style === 'pre' && !previous.gap;

  return afterCode && !row.gap && row.continuesCode === true;
};

/** Front matter is drawn as a table of its own, so its source is left out. */
export const isDrawn = (row: Row): boolean => row.gap !== undefined || row.style !== 'metadata';

/** Whether a block stands for hidden lines. Those that the reader opened are pages. */
export const isGap = ({ gap, rows }: Block): boolean => gap !== undefined && rows === undefined;

/** Where a page or a row of a document is among the blocks. A gap has the page beside it. */
export const placeOfPart = (blocks: readonly Block[], part: number | Row): number =>
  blocks.findIndex((block) => {
    const isPage = block.page === part && !isGap(block);

    return isPage || block.row === part;
  });

/** Tells blocks apart, also after everything is laid out anew. */
export const blockKey = (block: Block): string | number | Row => {
  if (block.fileNotes) {
    return 'notes' + block.index;
  }

  if (block.loading === true) {
    return 'loading' + block.index;
  }

  if (isGap(block)) {
    return 'gap' + block.index + ':' + block.gap;
  }

  const page = block.page < 0 ? -1 - block.index : block.page;

  return block.row ?? page;
};

export const isPicture = (file: FileEntry): boolean => file.image === true || file.picture === true;

const estimateFile = (file: FileEntry): number =>
  isPicture(file)
    ? rowHeights.image
    : Math.max(previewMin, Math.min(previewMax, (file.pages[0] ?? 1) * proseLine));

const estimateRow = (row: Row): number => {
  if (row.pictures) {
    return rowHeights.image;
  }

  return row.gap ? rowHeights.gap : paragraphHeight;
};

export const layout = (
  files: readonly FileEntry[],
  collapsed: Set<number>,
  heights: Map<number, number>,
  documents: Documents,
  listed: readonly number[] = Array.from(files.keys()),
  arrangement: Layout = 'split',
  gaps?: Gaps,
  line?: number,
  notes?: ReadonlyMap<number, readonly HTMLElement[]>,
): Plan => {
  const blocks: Block[] = [];
  const headers: Block[] = [];
  const starts = new Map<number, number>();
  const pages: number[] = [];
  // The first header starts in the dock, outside the scrollable content.
  let top = files.length > 0 ? -rowHeights.fileHeader : 0;

  const addNotes = (file: FileEntry, index: number) => {
    const fileNotes = notes?.get(index);

    if (fileNotes) {
      const page = firstNotePage - index;
      const height = heights.get(page) ?? fileNotes.length * rowHeights.fileHeader;

      blocks.push({ top, height, file, index, page, fileNotes });
      top += height;
    }
  };

  const addDocument = (file: FileEntry, index: number) => {
    const view = documents.loaded.get(index);

    if (!view) {
      const height = documents.estimates.get(index) ?? estimateFile(file);

      blocks.push({ top, height, file, index, page: file.first, loading: true });
      top += height;
    } else {
      const start = top;

      for (const row of view.visible) {
        if (!isDrawn(row)) {
          continue;
        }

        const height = documents.measured.get(row) ?? estimateRow(row);

        const previous = blocks.at(-1)?.row;
        const groupStart = row.block !== undefined && previous?.block !== row.block;

        blocks.push({
          top,
          height,
          file,
          index,
          page: file.first + row.page,
          row,
          groupStart,
          codeContinuation: continuesCode(row, previous),
        });

        top += height;
      }

      documents.estimates.set(index, top - start);
    }
  };

  const addPages = (file: FileEntry, index: number) => {
    const { first, pages: counts, breaks } = pagesIn(file, arrangement);
    const hunks = [0, ...(breaks ?? [])];
    let nextHunk = 0;

    const addPage = (page: number, rows: number, opened?: Pick<Block, 'gap' | 'next'>) => {
      const height = heights.get(page) ?? rows * (line ?? rowHeights.line);

      blocks.push({ top, height, file, index, page, rows, ...opened });
      pages.push(page);
      top += height;
    };

    const addGap = (gap: number, page: number) => {
      const parts = gaps?.partsOf(index, gap);

      const addOpened = (opened: OpenedPage) => {
        addPage(opened.page, opened.lines, { gap, next: opened.next });
      };

      parts?.above.forEach(addOpened);

      if (parts?.hidden) {
        blocks.push({ top, height: rowHeights.gap, file, index, page, gap });
        top += rowHeights.gap;
      }

      parts?.below.forEach(addOpened);
    };

    for (const [part, rows] of counts.entries()) {
      if (hunks[nextHunk] === part) {
        addGap(nextHunk, first + part);
        nextHunk++;
      }

      addPage(first + part, rows);
    }

    addGap(nextHunk, first + counts.length - 1);
  };

  for (const index of listed) {
    const file = files[index];

    if (!file) {
      continue;
    }

    const heading: Block = { top, height: rowHeights.fileHeader, file, index, page: -1 };
    const previous = blocks.at(-1);
    const closed = collapsed.has(index);

    if (previous && !(closed && collapsed.has(previous.index))) {
      heading.top += rowHeights.fileGap;
    }

    headers.push(heading);
    blocks.push(heading);
    top = heading.top + heading.height;
    starts.set(index, top);

    addNotes(file, index);

    if (!closed) {
      const add = documents.rendered.has(index) ? addDocument : addPages;

      add(file, index);
    }
  }

  return { blocks, headers, starts, pages, top };
};

export const locate = (blocks: Block[], top: number): number => {
  let low = 0;
  let high = blocks.length;

  while (low < high) {
    const mid = Math.floor((high + low) / 2);
    const block = blocks[mid];

    if (block && block.top + block.height <= top) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }

  return low;
};

/**
 * Picks the blocks to keep mounted: every visible block plus directional overscan bounded by a
 * code-row budget so mounted DOM stays small on large reviews.
 */
export const windowBlocks = (
  blocks: Block[],
  viewport: { readonly top: number; readonly height: number; readonly direction: 1 | -1 },
  limits: { readonly behind: number; readonly ahead: number; readonly maxCodeRows: number },
): { readonly first: number; readonly last: number } => {
  if (blocks.length === 0) {
    return { first: 0, last: -1 };
  }

  const lastIndex = blocks.length - 1;
  const visibleFirst = Math.min(lastIndex, locate(blocks, viewport.top));
  const visibleLast = Math.min(lastIndex, locate(blocks, viewport.top + viewport.height));

  let rows = 0;

  for (let index = visibleFirst; index <= visibleLast; index++) {
    const block = blocks[index];

    if (block) {
      rows += block.rows ?? 0;
    }
  }

  const above = viewport.direction < 0 ? limits.ahead : limits.behind;
  const below = viewport.direction > 0 ? limits.ahead : limits.behind;
  const targetFirst = Math.min(visibleFirst, locate(blocks, viewport.top - above));
  const targetLast = Math.min(lastIndex, locate(blocks, viewport.top + viewport.height + below));

  let first = visibleFirst;
  let last = visibleLast;

  const growForward = () => {
    while (last < targetLast) {
      const next = blocks[last + 1];

      if (!next) {
        break;
      }

      const added = next.rows ?? 0;

      if (added > 0 && rows + added > limits.maxCodeRows) {
        break;
      }

      rows += added;
      last++;
    }
  };

  const growBackward = () => {
    while (first > targetFirst) {
      const previous = blocks[first - 1];

      if (!previous) {
        break;
      }

      const added = previous.rows ?? 0;

      if (added > 0 && rows + added > limits.maxCodeRows) {
        break;
      }

      rows += added;
      first--;
    }
  };

  if (viewport.direction > 0) {
    growForward();
    growBackward();
  } else {
    growBackward();
    growForward();
  }

  return { first, last };
};

/** Zoom and a change of layout can leave the first row of a file this far below the top. */
export const headerTolerance = 2;

export const dockedHeader = (headers: Block[], top: number): Block | undefined =>
  headers[Math.max(0, locate(headers, top) - 1)];

export const fileStart = (header: Block | undefined): number =>
  header ? header.top + header.height : 0;

export const canvasHeight = (content: number, viewport: number): number =>
  Math.max(content, viewport);

// Leave room for float32 scroll rounding at the end of a scaled canvas.
const headroom = 3;

export const canvasScale = (height: number, viewport: number, available: number): number => {
  const range = height - viewport;

  return range > available + 1 ? range / Math.max(1, available - headroom) : 1;
};

// At low zoom several logical rows can share one representable browser scroll offset.
export const scrollLanding = (): ScrollLanding => {
  let target: { physical: number; logical: number } | undefined;

  return {
    record(physical, logical) {
      target = { physical, logical };
    },
    read(physical, scale, maximum) {
      if (target?.physical === physical && target.logical >= 0 && target.logical <= maximum) {
        return target.logical;
      }

      target = undefined;

      return Math.min(physical * scale, maximum);
    },
  };
};
