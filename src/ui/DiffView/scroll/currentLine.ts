import type { Layout, Place, Side } from '../layout/place.ts';
import { pagesIn, placeIn, startsIn } from '../layout/place.ts';
import type { Block, Documents, FileEntry } from '../layout/reviewLayout.ts';
import { isPending } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import { linesOn, newLineAt, readRows, selectedRows } from '../partMarks/changedRows.ts';
import type { PatchRow } from '../partMarks/changedRows.ts';
import type { PickedLines } from '../partMarks/partMarks.ts';
import type { Selected } from '../selection/selection.ts';

/** A line of the new version of a file. */
interface FileLine {
  readonly index: number;
  readonly line: number;
}

interface Context {
  readonly files: readonly FileEntry[];
  readonly documents: Documents;
  readonly cache: PageCache;
  readonly diffOf: PageRenderer['diffOf'];
  readonly blocks: () => readonly Block[];
  readonly layout: () => Layout;
  /** The last change that starts at or above a row. */
  readonly stopAt: (place: PickedLines['first']) => Stop | undefined;
}

/** Finds the lines that the reader is at, as an editor that opens the file counts them. */
export interface CurrentLine {
  /** The first selected line on screen, of one file or of any. */
  readonly inSelection: (
    selected: readonly Selected[],
    index?: number,
  ) => Promise<FileLine | undefined>;
  /** The line that is now in the place of a removed one, which a block shows. */
  readonly atRemoved: (block: Block, line: number) => Promise<FileLine | undefined>;
  readonly atStop: (stop: Stop) => FileLine;
  /** The first change of a file, or its first line when no change is known. */
  readonly inFile: (index: number) => FileLine;
}

const isKept = ({ row }: Block) => row?.block !== 'del';

export const currentLine = ({
  files,
  documents,
  cache,
  diffOf,
  blocks,
  layout,
  stopAt,
}: Context): CurrentLine => {
  /** The line of a row in a document. A removed row gives the line that is now in its place. */
  const lineOfRow = (block: Block): number => {
    const own = blocks().filter(({ index, row }) => index === block.index && row !== undefined);
    const place = Math.max(own.indexOf(block), 0);
    const kept = own.slice(place).find(isKept);

    if (block.row?.pictures) {
      return 1;
    }

    const above = own.slice(0, place).findLast(isKept);

    return (kept?.row?.start ?? above?.row?.end ?? 0) + 1;
  };

  const inFile = (index: number) => {
    const file = files[index];
    const line = file && pagesIn(file, layout()).stops?.[0]?.[1];

    return { index, line: Math.max(1, line ?? 1) };
  };

  const atStop = (stop: Stop) => {
    const { index, row } = stop.block;

    if (isPending(stop)) {
      return inFile(index);
    }

    const line = row ? lineOfRow(stop.block) : stop.line;

    return { index, line: Math.max(1, line) };
  };

  /**
   * Where a removed line is now. In two columns, it is on the same page as the line beside it, which
   * can be many pages further on in one column.
   */
  const lineAfter = async (block: Block, removed: Place) => {
    const { file } = block;
    const { page, line } = placeIn(file, removed, 'split');
    const rows = readRows(diffOf({ ...block, page }, await cache.load(page)), 'split');
    const own = linesOn(rows, 'left')[line];
    const start = startsIn(file, 'split')[page - file.first];

    return (own && newLineAt(rows, own)) ?? start?.[1];
  };

  const readBlock = async (block: Block) => {
    const drawn = layout();

    return readRows(diffOf(block, await cache.load(block.page)), drawn);
  };

  /** The line of a row of code, in one of the lines that a version has on the page. */
  const lineOfCode = async (
    block: Block,
    side: Side,
    own: readonly PatchRow[],
    start: PatchRow,
  ) => {
    const place = { page: block.page, side, line: own.indexOf(start) };
    const { row } = start;
    const line = start.new ?? (await lineAfter(block, place)) ?? stopAt({ block, row })?.line ?? 1;

    return Math.max(1, line);
  };

  const inCode = async ({ side, first, last }: Extract<Selected, { kind: 'code' }>) => {
    const block = blocks().find(({ page, rows }) => page === first.page && rows !== undefined);

    if (!block) {
      return undefined;
    }

    const rows = await readBlock(block);
    const end = last.page === first.page ? last : undefined;
    const [from, to] = selectedRows(rows, side, first, end);
    const own = linesOn(rows, side);
    const start = to > 0 ? own.find(({ row }) => row >= from) : own[first.line];

    if (!start) {
      return undefined;
    }

    return { block, row: start.row, line: await lineOfCode(block, side, own, start) };
  };

  const atRemoved = async (block: Block, line: number) => {
    const { index } = block;

    if (block.rows === undefined) {
      return block.row && { index, line: lineOfRow(block) };
    }

    const own = linesOn(await readBlock(block), 'left');
    const start = own.find(({ old }) => old === line);

    return start && { index, line: await lineOfCode(block, 'left', own, start) };
  };

  const inDocument = (part: Exclude<Selected, { kind: 'code' }>) => {
    const isSelected = ({ index, row }: Block) => {
      if (!row || part.kind === 'blocks') {
        return row !== undefined && part.kind === 'blocks' && part.blocks.includes(row);
      }

      const passage = documents.loaded.get(index)?.passages.get(row);

      return passage?.rows === part.rows && passage.line >= part.first && passage.line <= part.last;
    };

    const block = blocks().find(isSelected);

    return block && { block, row: 0, line: lineOfRow(block) };
  };

  return {
    inSelection: async (selected, index) => {
      const found = await Promise.all(
        selected.map(async (part) => (part.kind === 'code' ? inCode(part) : inDocument(part))),
      );

      const [first] = found
        .flatMap((place) => place ?? [])
        .filter(({ block }) => index === undefined || block.index === index)
        .toSorted((a, b) => a.block.top - b.block.top || a.row - b.row);

      return first && { index: first.block.index, line: first.line };
    },
    atRemoved,
    atStop,
    inFile,
  };
};
