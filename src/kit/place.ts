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
}

export interface PagedFile extends Pages {
  /** The pages in one column, when they differ from those in two. */
  readonly unified?: Pages & {
    /** Where each page starts and the last one ends. */
    readonly starts: Readonly<Record<Layout, readonly Start[]>>;
  };
}

export const pagesIn = (file: PagedFile, layout: Layout): Pages =>
  layout === 'unified' ? (file.unified ?? file) : file;

const holds = ({ first, pages }: Pages, page: number) =>
  page >= first && page < first + pages.length;

/** The first old line of a page, or the first new one when it has no old lines. */
export const firstPlace = (file: PagedFile, page: number, layout: Layout): Place => {
  const part = page - pagesIn(file, layout).first;
  const starts = file.unified?.starts[layout];
  const start = starts?.[part]?.[0];
  const side = start !== undefined && start === starts?.[part + 1]?.[0] ? 'right' : 'left';

  return { page, side, line: 0 };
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
  const part = Math.min(Math.max(0, before), target.pages.length - 1);

  return {
    page: target.first + part,
    side: place.side,
    line: Math.max(0, line - (starts[layout][part]?.[version] ?? line)),
  };
};
