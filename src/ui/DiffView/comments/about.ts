import { countLines } from '../../../core/lineRanges.ts';
import type { Gaps } from '../gaps/gaps.ts';
import { countStarts, pagesIn } from '../layout/place.ts';
import type { Layout } from '../layout/place.ts';
import { blockKey } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import type { Stop } from '../layout/stops.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import { linesOn, readRows } from '../partMarks/changedRows.ts';
import type { PatchRow } from '../partMarks/changedRows.ts';
import type { PartMarks, PickedLines } from '../partMarks/partMarks.ts';
import type { Row } from '../prose/markdown.ts';
import type { Selected } from '../selection/selection.ts';
import { aroundOf } from './around.ts';
import type { Comments } from './comments.ts';
import { coverSelection, lastLine } from './lines.ts';
import type { Covered, SelectedPage } from './lines.ts';
import { coverRows, placeInRows } from './rendered.ts';
import type { Cut } from './words.ts';

/** Lines to comment on, and where the first of them is. */
export interface About {
  readonly index: number;
  readonly covered: Covered;
  readonly first: PickedLines['first'];
  /** The page of the last one. */
  readonly last: Block;
}

/** Lines to comment on, also when they are from another version of the review. */
export type Asked = Pick<About, 'index' | 'covered'>;

interface Context {
  readonly comments: Pick<Comments, 'fits'>;
  readonly blocks: () => readonly Block[];
  readonly documents: Pick<Documents, 'loaded' | 'rendered'>;
  readonly gaps: Pick<Gaps, 'partsOf'>;
  readonly cache: Pick<PageCache, 'load'>;
  readonly diffOf: PageRenderer['diffOf'];
  readonly marks: Pick<PartMarks, 'hunkOf' | 'linesOf'>;
  readonly layout: () => Layout;
  readonly selected: () => readonly Selected[];
  readonly currentStop: () => Stop | undefined;
  readonly isClosed: (index: number) => boolean;
}

const firstRow = ({ rows, side, first }: SelectedPage & { readonly rows: readonly PatchRow[] }) =>
  linesOn(rows, side)[first?.line ?? 0]?.row ?? 0;

/** Finds what a new comment would be about. */
export const commentSubjects = ({
  comments,
  blocks,
  documents,
  gaps,
  cache,
  diffOf,
  marks,
  layout,
  selected,
  currentStop,
  isClosed,
}: Context): {
  readonly aboutSelected: () => Promise<About | undefined>;
  /** What is selected, or else the current change. */
  readonly aboutHere: () => Promise<About | undefined>;
  /** What is selected in each file, or else the current change, also in files without comments. */
  readonly aboutPlaces: () => Promise<readonly About[]>;
  /** What is at these lines, which an older version of the review had too. */
  readonly aboutAgain: (asked: Asked) => About | undefined;
  readonly pageOf: (about: About) => Promise<Block | undefined>;
} => {
  const rowsOf = async (block: Block) =>
    readRows(diffOf(block, await cache.load(block.page)), layout());

  /** What a comment on some rows would be about: those in the first rendered document. */
  const aboutRows = (
    isPicked: (row: Row, index: number) => boolean,
    cut?: Cut,
  ): About | undefined => {
    const all = blocks().filter(({ row, index }) => row !== undefined && isPicked(row, index));
    const [first] = all;
    const inFile = all.filter(({ index }) => index === first?.index);
    const last = inFile.at(-1);
    const rows = first && documents.loaded.get(first.index)?.visible;
    const covered = rows && coverRows(rows, new Set(inFile.flatMap(({ row }) => row ?? [])), cut);

    return last && covered && { index: last.index, covered, first: { block: first, row: 0 }, last };
  };

  const aboutSelectedRows = (left: ReadonlySet<number>) => {
    const parts = selected();
    const text = parts.find((part) => part.kind === 'prose');

    return aboutRows((row, index) => {
      if (left.has(index)) {
        return false;
      }

      const passage = documents.loaded.get(index)?.passages.get(row);
      const isIn = text !== undefined && passage?.rows === text.rows;
      const hasText = isIn && passage.line >= text.first && passage.line <= text.last;

      return hasText || parts.some((part) => part.kind === 'blocks' && part.blocks.includes(row));
    }, text);
  };

  /** What a comment on selected code would be about: its lines in the first file that has some. */
  const aboutCode = async (
    parts: readonly Extract<Selected, { kind: 'code' }>[],
    drawn: readonly Block[],
  ): Promise<About | undefined> => {
    const inFile = drawn.filter(({ index }) => index === drawn[0]?.index);
    const last = inFile.at(-1);

    if (!last) {
      return undefined;
    }

    const sources = await Promise.all(
      inFile.map(async (block) => ({ block, rows: await rowsOf(block) })),
    );

    const some = sources.flatMap(({ block, rows }) =>
      parts
        .filter((part) => part.pages.includes(block.page))
        .map((part) => ({
          block,
          rows,
          side: part.side,
          first: part.first.page === block.page ? part.first : undefined,
          last: part.last.page === block.page ? part.last : undefined,
        })),
    );

    const [start] = some;
    const covered = coverSelection(some satisfies SelectedPage[], last.file.isQuiet === true);

    // A selection can start past the last line of a file, and then has no line of it.
    return start && covered
      ? {
          index: last.index,
          covered,
          first: { block: start.block, row: firstRow(start) },
          last,
        }
      : aboutCode(
          parts,
          drawn.filter(({ index }) => index !== last.index),
        );
  };

  const aboutSelectedCode = (left: ReadonlySet<number>) => {
    const parts = selected().filter((part) => part.kind === 'code');
    const pages = new Set(parts.flatMap((part) => part.pages));
    const coded = blocks().filter(({ page, rows }) => rows !== undefined && pages.has(page));
    const drawn = coded.filter(({ index }) => !left.has(index));

    return aboutCode(parts, drawn);
  };

  /** The part that is selected in the first file that has some, without those to leave out. */
  const aboutFirst = async (left: ReadonlySet<number> = new Set()): Promise<About | undefined> => {
    const inRows = aboutSelectedRows(left);
    const inCode = await aboutSelectedCode(left);
    const isFirst = (inRows?.last.top ?? Infinity) < (inCode?.last.top ?? Infinity);

    return isFirst ? inRows : inCode;
  };

  const aboutSelected = async () =>
    blocks()[0]?.file.unchanged === true ? undefined : aboutFirst();

  /** What a comment on the current change would be about. */
  const aboutCurrent = async (): Promise<About | undefined> => {
    const stop = currentStop();

    if (!stop || isClosed(stop.block.index)) {
      return undefined;
    }

    if (stop.block.row) {
      const hunk = await marks.hunkOf(stop);

      return aboutRows((row) => hunk?.kind === 'blocks' && hunk.blocks.includes(row));
    }

    if (stop.block.rows === undefined) {
      return undefined;
    }

    const lines = await marks.linesOf(stop);
    const { block, row } = stop;
    const covered = { lines, under: lines.new.length > 0 ? 'new' : 'old' } as const;

    return countLines(lines) === 0
      ? undefined
      : { index: block.index, covered, first: { block, row }, last: block };
  };

  const aboutHere = () => (selected().length > 0 ? aboutSelected() : aboutCurrent());

  const aboutEach = async (found: readonly About[] = []): Promise<readonly About[]> => {
    const next = await aboutFirst(new Set(found.map(({ index }) => index)));

    return next ? aboutEach([...found, next]) : found;
  };

  const aboutPlaces = async () => {
    if (selected().length > 0) {
      return aboutEach();
    }

    const current = await aboutCurrent();

    return current ? [current] : [];
  };

  const aboutAgain = ({ index, covered }: Asked): About | undefined => {
    const inFile = blocks().filter((block) => block.index === index);
    const [top] = inFile;

    if (!top) {
      return undefined;
    }

    const rows = documents.rendered.has(index) ? documents.loaded.get(index)?.visible : undefined;
    const place = rows && placeInRows(rows, covered);
    const row = place && rows[place.at];
    const version = covered.under === 'old' ? 0 : 1;
    const starts = countStarts(top.file, layout());
    const part = starts.findLastIndex((start) => start[version] <= lastLine(covered));
    const page = pagesIn(top.file, layout()).first + part;
    // Lines that the reader opened can come before the first page.
    const block = inFile.find((one) => (row ? one.row === row : one.page === page)) ?? top;

    return { index, covered, first: { block, row: 0 }, last: block };
  };

  /** Finds the page that a new comment is drawn on, from the page of its first line. */
  const pageOf = async ({ covered, first, last }: About): Promise<Block | undefined> => {
    const { block: start } = first;

    if (last.row) {
      return last;
    }

    const search = async (from: number): Promise<Block | undefined> => {
      const block = blocks()[from];

      if (block?.index !== start.index) {
        return undefined;
      }

      if (block.rows !== undefined && block.page >= 0) {
        const diff = diffOf(block, await cache.load(block.page));

        if (diff && comments.fits(covered, diff, aroundOf(blocks(), gaps, block))) {
          return block;
        }
      }

      return search(from + 1);
    };

    const place = blocks().findIndex((block) => blockKey(block) === blockKey(start));

    return search(place);
  };

  return { aboutSelected, aboutHere, aboutPlaces, aboutAgain, pageOf };
};
