export type Layout = 'split' | 'unified';

export type Side = 'left' | 'right';

/** A line of one version of a file, counted from the start of its page. */
export interface Place {
  readonly page: number;
  readonly side: Side;
  readonly line: number;
}

/** The first old and the first new line of a page, or the next ones when it has none. */
export type Start = readonly [number, number];

export interface Pages {
  readonly first: number;
  readonly pages: readonly number[];
  /** The pages that start a hunk, apart from the first. */
  readonly breaks?: readonly number[];
  /**
   * The row of the file where each change starts, its line in the new version or 0, and the old line
   * when it starts with lines only removed.
   */
  readonly stops?: readonly (readonly [number, number, number?])[];
}

/** Both layouts of a diff, and what it hides. */
interface Diff extends Pages {
  /**
   * What the diff hides before each hunk and after the last one: the first old and new line, and how
   * many there are if the diff says so.
   */
  readonly gaps?: readonly (readonly [number, number, number?])[];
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
}

export const pagesIn = (file: PagedFile, layout: Layout): Pages =>
  layout === 'unified' ? (file.unified ?? file) : file;

/** Where the pages of a layout start. Only a file with two diffs or other pages in one column tells. */
export const startsIn = (file: PagedFile, layout: Layout): readonly Start[] => {
  const { unified, quiet, isQuiet = false } = file;

  return unified?.starts[layout] ?? quiet?.starts[isQuiet ? 'quiet' : 'whole'] ?? [];
};

const holds = ({ first, pages }: Pages, page: number) =>
  page >= first && page < first + pages.length;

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
