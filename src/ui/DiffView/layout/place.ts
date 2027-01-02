import type { Lines } from '../../../core/lineRanges.ts';
import type { Pages, Start } from '../../../core/review.ts';

export type Layout = 'split' | 'unified';

export type Side = 'left' | 'right';

/** A line of one version of a file. */
export interface Spot {
  readonly side: Side;
  readonly line: number;
}

/** A line of one version of a file, counted from the start of its page. */
export interface Place {
  readonly page: number;
  readonly side: Side;
  readonly line: number;
}

interface Diff extends Pages {
  /** The unchanged new lines that comments are about, which the reader has to view too. */
  readonly commented?: Lines['new'];
  /**
   * What the diff hides before each hunk and after the last one: the first old and new line, and how
   * many there are if the diff says so.
   */
  readonly gaps?: readonly (readonly [number, number, number?])[];
  /** Lines that stand elsewhere in the new version: the first old and new one, and how many. */
  readonly moves?: readonly (readonly [number, number, number])[];
  /** The pages in one column, when they differ from those in two. */
  readonly unified?: Pages & { readonly starts: Readonly<Record<Layout, readonly Start[]>> };
}

/** The diff without whitespace changes. */
interface Quiet extends Diff {
  readonly additions: number;
  readonly deletions: number;
  /** Where each page starts in two columns, for this diff and the whole one. */
  readonly starts: Readonly<Record<'quiet' | 'whole', readonly Start[]>>;
}

export interface PagedFile extends Diff {
  /** The diff without whitespace changes, when that hides something. */
  readonly quiet?: Quiet;
  /** Whether the pages are those of the diff without whitespace changes. */
  readonly isQuiet?: boolean;
  /** Where the pages of the whole diff start, when they are the same in both layouts. */
  readonly pageStarts?: readonly Start[];
}

export const pagesIn = (file: PagedFile, layout: Layout): Pages =>
  layout === 'unified' ? (file.unified ?? file) : file;

/** Where the pages of a layout start, if the file tells. */
export const startsIn = (file: PagedFile, layout: Layout): readonly Start[] => {
  const { unified, quiet, isQuiet = false, pageStarts = [] } = file;

  return unified?.starts[layout] ?? quiet?.starts[isQuiet ? 'quiet' : 'whole'] ?? pageStarts;
};

/** Where the pages start, counted from their rows when the file does not tell. */
export const countStarts = (file: PagedFile, layout: Layout): readonly Start[] => {
  const known = startsIn(file, layout);
  const { pages, breaks = [] } = pagesIn(file, layout);
  const { gaps = [] } = file;
  let hunk = 0;
  let next: Start = [1, 1];

  const count = (rows: number, page: number): Start => {
    if (page === 0 || page === breaks[hunk - 1]) {
      const [old, own, hidden = 0] = gaps[hunk] ?? next;

      next = [old + hidden, own + hidden];
      hunk++;
    }

    const start = next;

    next = [start[0] + rows, start[1] + rows];

    return start;
  };

  return known.length > 0 ? known : pages.map(count);
};

const holds = ({ first, pages }: Pages, page: number) =>
  page >= first && page < first + pages.length;

/** Finds the page of a layout that a line of one version is on, or belongs before. */
export const pageWith = (
  file: PagedFile,
  line: { readonly side: Side; readonly number: number },
  layout: Layout,
): number | undefined => {
  const version = line.side === 'left' ? 0 : 1;
  const starts = startsIn(file, layout);
  const part = starts.findLastIndex((start) => start[version] <= line.number);

  return starts.length === 0 ? undefined : pagesIn(file, layout).first + Math.max(0, part);
};

/** Finds the same line in the pages of a layout. */
export const placeIn = (file: PagedFile, place: Place, layout: Layout): Place => {
  const target = pagesIn(file, layout);
  const from = layout === 'unified' ? 'split' : 'unified';

  // Lines that the reader opened have the same pages in both layouts.
  if (!file.unified || !holds(pagesIn(file, from), place.page)) {
    return place;
  }

  const { starts } = file.unified;
  const version = place.side === 'left' ? 0 : 1;
  const start = starts[from][place.page - pagesIn(file, from).first]?.[version] ?? 1;
  const line = start + place.line;

  const part = Math.max(
    0,
    starts[layout].findLastIndex((other) => other[version] <= line),
  );

  return {
    page: target.first + part,
    side: place.side,
    line: Math.max(0, line - (starts[layout][part]?.[version] ?? line)),
  };
};
