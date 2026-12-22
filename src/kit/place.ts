export type Layout = 'split' | 'unified';

export type Side = 'left' | 'right';

/** A line of one version of a file, counted from the start of its page. */
export interface Place {
  readonly page: number;
  readonly side: Side;
  readonly line: number;
}

/**
 * The first old and the first new line of a page, or the next ones when it has none. Then which of
 * the two comes first.
 */
type Start = readonly [number, number, 0 | 1];

export interface Pages {
  readonly first: number;
  readonly pages: readonly number[];
  /** The pages that start a hunk, apart from the first. */
  readonly breaks?: readonly number[];
}

export interface PagedFile extends Pages {
  /** The pages in one column, when they differ from those in two. */
  readonly unified?: Pages & {
    readonly starts: Readonly<Record<Layout, readonly Start[]>>;
  };
}

export const pagesIn = (file: PagedFile, layout: Layout): Pages =>
  layout === 'unified' ? (file.unified ?? file) : file;

const holds = ({ first, pages }: Pages, page: number) =>
  page >= first && page < first + pages.length;

/** The first line of a page. */
export const firstPlace = (file: PagedFile, page: number, layout: Layout): Place => {
  const start = file.unified?.starts[layout][page - pagesIn(file, layout).first];

  return { page, side: start?.[2] === 1 ? 'right' : 'left', line: 0 };
};

/** Finds the same line in the pages of a layout. */
export const placeIn = (file: PagedFile, place: Place, layout: Layout): Place => {
  const target = pagesIn(file, layout);

  if (!file.unified || holds(target, place.page)) {
    return place;
  }

  const from = layout === 'unified' ? 'split' : 'unified';
  const { starts } = file.unified;
  const version = place.side === 'left' ? 0 : 1;
  const start = starts[from][place.page - pagesIn(file, from).first]?.[version] ?? 1;
  const line = start + place.line;

  const before = starts[layout].findLastIndex((other) => other[version] <= line);
  const part = Math.max(0, before);

  return {
    page: target.first + part,
    side: place.side,
    line: Math.max(0, line - (starts[layout][part]?.[version] ?? line)),
  };
};
