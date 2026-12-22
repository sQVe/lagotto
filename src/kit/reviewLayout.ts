import type { Row } from './markdown.ts';
import type { DocumentView } from './prose.ts';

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
  codeContinuation?: boolean;
}

export interface Documents {
  rendered: Set<number>;
  loaded: Map<number, DocumentView>;
  measured: WeakMap<Row, number>;
  estimates: Map<number, number>;
}

export const headerHeight = 38;

const lineHeight = 20;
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
): { blocks: Block[]; headers: Block[]; offsets: number[]; top: number } => {
  const blocks: Block[] = [];
  const offsets: number[] = [];
  const headers: Block[] = [];
  // The first header starts in the dock, outside the scrollable content.
  let top = files.length > 0 ? -headerHeight : 0;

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

  for (const [index, file] of files.entries()) {
    const heading = { top, height: headerHeight, file, index, page: -1 };

    headers.push(heading);
    blocks.push(heading);
    top += headerHeight;
    offsets.push(top);

    if (collapsed.has(index)) {
      continue;
    }

    if (documents.rendered.has(index)) {
      addDocument(file, index);

      continue;
    }

    for (const [part, rows] of file.pages.entries()) {
      const height = heights.get(file.first + part) ?? rows * lineHeight;

      blocks.push({ top, height, file, index, page: file.first + part });
      top += height;
    }
  }

  return { blocks, headers, offsets, top };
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

// Above 2^24, Chromium can round a requested odd scroll offset down to the previous pixel.
export const scrollTarget = (top: number, scale: number): number => {
  const offset = Math.ceil(top / scale);

  return Math.fround(offset) < offset ? offset + 1 : offset;
};

// Leave room for fractional viewport heights and float32 scroll rounding at the last jump.
const headroom = 3;

export const canvasHeight = (content: number, last: number, viewport: number): number => {
  const end = last > 0 ? Math.ceil(last) + headroom : 0;

  return Math.max(content, viewport + end);
};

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
