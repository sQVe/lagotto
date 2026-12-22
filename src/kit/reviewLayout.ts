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
  readonly kind: string;
  readonly closed?: boolean;
  readonly markdown?: boolean;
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
}

export interface Documents {
  rendered: Set<number>;
  loaded: Map<number, DocumentView>;
  measured: WeakMap<Row, number>;
  estimates: Map<number, number>;
}

/** Which files to draw, and in what order. Null draws them all, or as the review lists them. */
export interface Arrangement {
  readonly order: readonly number[] | null;
  readonly shown: readonly number[] | null;
}

export const arrange = (count: number, { order, shown }: Arrangement): readonly number[] => {
  const all = order ?? Array.from({ length: count }, (_, index) => index);

  if (shown === null) {
    return all;
  }

  const matches = new Set(shown);

  return all.filter((index) => matches.has(index));
};

/**
 * Selecting and copying across files needs numbers that rise down the screen. Page numbers only do
 * so in the review's own order, so this lists the pages as they are drawn.
 */
export const pagesInOrder = (
  files: readonly { first: number; pages: readonly number[] }[],
  order: readonly number[] | null,
): number[] =>
  arrange(files.length, { order, shown: null }).flatMap((index) => {
    const file = files[index];

    return file ? Array.from(file.pages, (_, part) => file.first + part) : [];
  });

const previewMin = 64;
const previewMax = 800;
const proseLine = 26;
const gapHeight = 32;
const paragraphHeight = 48;

const continuesCode = (row: Row, previous?: Row): boolean => {
  const afterCode = previous?.style === 'pre' && !previous.gap;

  return afterCode && !row.gap && row.continuesCode === true;
};

export const layout = (
  files: readonly FileEntry[],
  collapsed: Set<number>,
  heights: Map<number, number>,
  documents: Documents,
  listed: readonly number[] = Array.from(files.keys()),
): { blocks: Block[]; headers: Block[]; starts: Map<number, number>; top: number } => {
  const blocks: Block[] = [];
  const headers: Block[] = [];
  const starts = new Map<number, number>();
  // The first header starts in the dock, outside the scrollable content.
  let top = files.length > 0 ? -rowHeights.fileHeader : 0;

  const addDocument = (file: FileEntry, index: number) => {
    const view = documents.loaded.get(index);

    if (!view) {
      const height =
        documents.estimates.get(index) ??
        Math.max(previewMin, Math.min(previewMax, (file.pages[0] ?? 1) * proseLine));

      blocks.push({ top, height, file, index, page: file.first, loading: true });
      top += height;
    } else {
      const start = top;

      for (const row of view.visible) {
        if (!row.gap && row.style === 'metadata') {
          continue;
        }

        const height = documents.measured.get(row) ?? (row.gap ? gapHeight : paragraphHeight);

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

  for (const index of listed) {
    const file = files[index];

    if (!file) {
      continue;
    }

    const heading = { top, height: rowHeights.fileHeader, file, index, page: -1 };

    headers.push(heading);
    blocks.push(heading);
    top += rowHeights.fileHeader;
    starts.set(index, top);

    if (collapsed.has(index)) {
      continue;
    }

    if (documents.rendered.has(index)) {
      addDocument(file, index);

      continue;
    }

    let nextBreak = 0;

    for (const [part, rows] of file.pages.entries()) {
      const hunkStart = file.breaks?.[nextBreak] === part;

      if (hunkStart) {
        nextBreak++;
      }

      const lines = (rows + Number(hunkStart)) * rowHeights.line;
      const scrollbar = part === file.pages.length - 1 ? rowHeights.scrollbar : 0;
      const height = heights.get(file.first + part) ?? lines + scrollbar;

      blocks.push({ top, height, file, index, page: file.first + part, hunkStart });
      top += height;
    }
  }

  return { blocks, headers, starts, top };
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
