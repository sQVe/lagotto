export type Layout = 'split' | 'unified';

export type Side = 'left' | 'right';

/** A line of one version of a file, counted from the start of its page. */
export interface Place {
  readonly page: number;
  readonly side: Side;
  readonly line: number;
}

/** The first old and the first new line of a page, or the next ones when it has none. */
type Start = readonly [number, number];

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

export interface PagedFile extends Pages {
  /**
   * What the diff hides before each hunk and after the last one: the first old and new line, and how
   * many there are if the diff says so.
   */
  readonly gaps?: readonly (readonly [number, number, number?])[];
  /** The pages in one column, when they differ from those in two. */
  readonly unified?: Pages & { readonly starts: Readonly<Record<Layout, readonly Start[]>> };
}

export const pagesIn = (file: PagedFile, layout: Layout): Pages =>
  layout === 'unified' ? (file.unified ?? file) : file;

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
