import type { Row } from './markdown.ts';
import type { DocumentView } from './prose.ts';
import { rowHeights } from './rowHeights.ts';

interface ScrollLanding {
  record: (physical: number, logical: number) => void;
  read: (physical: number, scale: number, maximum: number) => number;
}

export interface FileEntry {
  readonly path: string;
  readonly first: number;
  readonly pages: readonly number[];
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
  readonly breaks?: readonly number[];
}

export interface Block {
  top: number;
  height: number;
  file: FileEntry;
  index: number;
  page: number;
  row?: Row;
  loading?: boolean;
  groupStart?: boolean;
  hunkStart?: boolean;
  codeContinuation?: boolean;
  cardEnd?: boolean;
  /** The header of a file that shows nothing below it. */
  closed?: boolean;
  joinsPrevious?: boolean;
  joinsNext?: boolean;
}

export interface Documents {
  rendered: Set<number>;
  loaded: Map<number, DocumentView>;
  measured: WeakMap<Row, number>;
  estimates: Map<number, number>;
}

interface Plan {
  blocks: Block[];
  headers: Block[];
  starts: Map<number, number>;
  /** The pages drawn as code, down the screen. Only these can be selected and copied. */
  pages: number[];
  top: number;
}

const previewMin = 64;
const previewMax = 800;
const proseLine = 26;
const gapHeight = 32;
const paragraphHeight = 48;

const continuesCode = (row: Row, previous?: Row): boolean => {
  const afterCode = previous?.style === 'pre' && !previous.gap;

  return afterCode && !row.gap && row.continuesCode === true;
};

export const isPicture = (file: FileEntry): boolean => file.image === true || file.picture === true;

/** Closes the card of the file added last. */
const closeCard = (blocks: readonly Block[]) => {
  const last = blocks.at(-1);

  if (last && last.page >= 0) {
    last.cardEnd = true;
  } else if (last) {
    last.closed = true;
  }
};

/** Joins a closed file to a closed one before it, and reports whether it did. */
const joinCards = (header: Block, previous: Block | undefined, closed: boolean): boolean => {
  if (!closed || previous?.closed !== true) {
    return false;
  }

  previous.joinsNext = true;
  header.joinsPrevious = true;

  return true;
};

const estimateFile = (file: FileEntry): number =>
  isPicture(file)
    ? rowHeights.image
    : Math.max(previewMin, Math.min(previewMax, (file.pages[0] ?? 1) * proseLine));

const estimateRow = (row: Row): number => {
  if (row.pictures) {
    return rowHeights.image;
  }

  return row.gap ? gapHeight : paragraphHeight;
};

export const layout = (
  files: readonly FileEntry[],
  collapsed: Set<number>,
  heights: Map<number, number>,
  documents: Documents,
  listed: readonly number[] = Array.from(files.keys()),
): Plan => {
  const blocks: Block[] = [];
  const headers: Block[] = [];
  const starts = new Map<number, number>();
  const pages: number[] = [];
  // The first header starts in the dock, outside the scrollable content.
  let top = files.length > 0 ? -rowHeights.fileHeader : 0;

  const addDocument = (file: FileEntry, index: number) => {
    const view = documents.loaded.get(index);

    if (!view) {
      const height = documents.estimates.get(index) ?? estimateFile(file);

      blocks.push({ top, height, file, index, page: file.first, loading: true });
      top += height;
    } else {
      const start = top;

      for (const row of view.visible) {
        if (!row.gap && row.style === 'metadata') {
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
    let nextBreak = 0;

    for (const [part, rows] of file.pages.entries()) {
      const hunkStart = file.breaks?.[nextBreak] === part;

      if (hunkStart) {
        nextBreak++;
      }

      const lines = (rows + Number(hunkStart)) * rowHeights.line;
      const edge = part === file.pages.length - 1 ? rowHeights.cardEdge : 0;
      const estimate = lines + edge;
      const height = heights.get(file.first + part) ?? estimate;

      blocks.push({ top, height, file, index, page: file.first + part, hunkStart });
      pages.push(file.first + part);
      top += height;
    }
  };

  for (const index of listed) {
    const file = files[index];

    if (!file) {
      continue;
    }

    const heading: Block = { top, height: rowHeights.fileHeader, file, index, page: -1 };
    const previous = blocks.at(-1);
    const closed = collapsed.has(index);

    if (previous && !joinCards(heading, previous, closed)) {
      heading.top += rowHeights.fileGap;
    }

    headers.push(heading);
    blocks.push(heading);
    top = heading.top + heading.height;
    starts.set(index, top);

    if (!closed) {
      const add = documents.rendered.has(index) ? addDocument : addPages;

      add(file, index);
    }

    closeCard(blocks);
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

const codeRows = (block: Block): number => {
  if (block.page < 0 || block.row !== undefined || block.loading === true) {
    return 0;
  }

  return block.file.pages[block.page - block.file.first] ?? 1;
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
      rows += codeRows(block);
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

      const added = codeRows(next);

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

      const added = codeRows(previous);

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
