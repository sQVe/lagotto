import { Equal } from 'effect';

import {
  addLines,
  countLines,
  everyLine,
  holdsLine,
  noLines,
  removeLines,
} from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import type { Part } from '../../../core/review.ts';
import { buttonElement } from '../../../kit/controls/button.ts';
import { iconElement } from '../../../kit/icons/iconElement.ts';
import { icons } from '../../../kit/icons/icons.ts';
import { setTip } from '../../../kit/overlays/Tooltip.ts';
import type { Layout, Side } from '../layout/place.ts';
import { locate } from '../layout/reviewLayout.ts';
import type { Block, Documents } from '../layout/reviewLayout.ts';
import { isToView } from '../layout/rowLines.ts';
import type { StopList } from '../layout/stopList.ts';
import type { RowsOn } from '../layout/stopParts.ts';
import { isPending, rowFrom } from '../layout/stops.ts';
import type { Stop } from '../layout/stops.ts';
import type { PageCache } from '../pages/pageCache.ts';
import type { PageRenderer } from '../pages/pageRenderer/pageRenderer.ts';
import type { Row } from '../prose/markdown.ts';
import type { Hunk } from '../selection/picks.ts';
import type { Selected } from '../selection/selection.ts';
import {
  isChanged,
  joinKnown,
  lastChangedRow,
  linesBetween,
  linesOn,
  rangesBetween,
  readRows,
  selectedRows,
} from './changedRows.ts';
import type { ChangedLine } from './leftLines.ts';

export interface Picked {
  readonly index: number;
  readonly lines: Lines;
  /** Whether they were picked while the file hid whitespace changes. */
  readonly quiet?: boolean;
}

interface Stretch {
  readonly block: Block;
  readonly from: number;
  readonly to: number;
}

/** The lines that a selection touches, and where the first and the last of them are. */
export interface PickedLines {
  readonly picked: readonly Picked[];
  readonly first: { readonly block: Block; readonly row: number };
  readonly last: { readonly block: Block; readonly row: number };
}

interface Context {
  readonly documents: Documents;
  readonly cache: PageCache;
  readonly diffOf: PageRenderer['diffOf'];
  readonly blocks: () => Block[];
  readonly stops: Pick<StopList, 'again' | 'all' | 'numberAt'>;
  /** Makes a change that can part or join changes, and gives the reader's own ones new numbers. */
  readonly regroup: (change: () => void) => void;
  readonly layout: () => Layout;
}

export interface PartMarks {
  readonly set: (viewed: ReadonlySet<number>, parts: readonly (typeof Part.Type)[]) => void;
  readonly viewed: (index: number) => Lines;
  /** The viewed lines of each file that is viewed in part. It is another map when they change. */
  readonly parts: () => ReadonlyMap<number, Lines>;
  /**
   * The lines on a page of code with the rows they are drawn in, if they are known. They change only
   * in `pair`, so changes do not part or join when a page comes or goes.
   */
  readonly rowsOn: RowsOn;
  /** Reads which lines are beside each other on these pages, or on each one that is not read yet. */
  readonly pair: (pages?: Iterable<number>) => void;
  /** Reads that again for every page, because the code is drawn in another way. */
  readonly pairAll: () => void;
  /** How many changed lines are left of a file that is viewed in part. */
  readonly left: (index: number) => number | undefined;
  readonly isViewed: (picked: readonly Picked[]) => boolean;
  /** Counts as unviewed while all its pages are missing, unless the file has nothing left to view. */
  readonly isStopViewed: (stop: Stop) => boolean;
  readonly linesOf: (stop: Stop) => Promise<Lines>;
  readonly hunkOf: (stop: Stop) => Promise<Hunk | undefined>;
  /** The changed lines of a change in code, down the screen. A rendered document has none. */
  readonly changedIn: (stop: Stop) => Promise<readonly ChangedLine[]>;
  /** The changed lines in code from the start of a change up to another one in its file. */
  readonly changedBetween: (start: Stop, end: Stop | undefined) => Promise<readonly ChangedLine[]>;
  /** Where a changed line is, once its page is here. */
  readonly changeAt: (
    line: Pick<ChangedLine, 'side' | 'page' | 'line'>,
  ) => Pick<Stop, 'block' | 'row'> | undefined;
  /** The last row that Space marks of a change, unless one of its pages is not here. */
  readonly endOf: (stop: Stop) => Pick<Stop, 'block' | 'row'> | undefined;
  readonly linesIn: (selected: readonly Selected[]) => Promise<PickedLines | undefined>;
  /**
   * The next change of the same file that is not fully viewed, counted from the first one. Fails
   * when the file is drawn in another way or gets other marks meanwhile.
   */
  readonly nextFrom: (index: number, change: number) => Promise<number | undefined>;
}

/** Picks lines of a file as it is drawn there. It can be drawn in another way by the time they count. */
export const pickIn = ({ index, file }: Pick<Block, 'index' | 'file'>, lines: Lines): Picked => ({
  index,
  lines,
  ...(file.isQuiet === true ? { quiet: true } : {}),
});

const isEmpty = (lines: Lines) => countLines(lines) === 0;

const textWithout = (tag: 'ins' | 'del', rows: readonly Row[]) =>
  rows
    .map(({ parts }) => parts.flatMap((part) => (part.tag === tag ? [] : part.text)).join(''))
    .join('\n');

/** The text of some rows in the new version, or in the old one when they are all removed. */
const newText = (rows: readonly Row[]) => {
  // A rule or a fence has no text, but a blank line of code is a line.
  const written = rows.filter(
    ({ parts, style }) => style === 'pre' || parts.some(({ text }) => text !== ''),
  );

  const added = written.filter(({ block }) => block !== 'del');

  return added.length > 0 ? textWithout('del', added) : textWithout('ins', written);
};

const hunkInProse = (stretches: readonly Stretch[]): Hunk => {
  const blocks = stretches.flatMap(({ block: { row } }) => (row && isToView(row) ? row : []));

  return { kind: 'blocks', blocks, text: newText(blocks) };
};

export const partMarks = ({
  documents,
  cache,
  diffOf,
  blocks,
  stops,
  regroup,
  layout,
}: Context): PartMarks => {
  let whole: ReadonlySet<number> = new Set();
  let parts = new Map<number, typeof Part.Type>();
  let partLines: ReadonlyMap<number, Lines> = new Map();

  /** The pages that say which lines are beside each other, with their rows once they were here. */
  const paired = new Map<
    number,
    { file: Block['file']; rows: ReturnType<typeof readRows> | undefined }
  >();

  let pairings = 0;

  const viewed = (index: number) =>
    whole.has(index) ? everyLine : (partLines.get(index) ?? noLines);

  const drawnRows = (file: Block['file'], page: number) => {
    const text = cache.peek(page);

    return text === undefined ? undefined : readRows(diffOf({ file, page }, text), layout());
  };

  const rowsOn: RowsOn = (file, page) => {
    const known = paired.get(page) ?? { file, rows: drawnRows(file, page) };

    paired.set(page, known);

    return known.rows;
  };

  const unread = () =>
    Array.from(paired).flatMap(([page, { rows }]) => (rows === undefined ? page : []));

  const pair = (pages: Iterable<number> = unread()) => {
    // Only two columns have lines beside each other.
    if (layout() !== 'split') {
      return;
    }

    const found = Array.from(pages).flatMap((page) => {
      const known = paired.get(page);
      const rows = known && drawnRows(known.file, page);

      return known && rows && !Equal.equals(known.rows, rows)
        ? [{ page, file: known.file, rows }]
        : [];
    });

    if (found.length === 0) {
      return;
    }

    pairings++;

    regroup(() => {
      for (const { page, file, rows } of found) {
        paired.set(page, { file, rows });
      }
    });
  };

  const isViewed = (picked: readonly Picked[]) =>
    picked.every(({ index, lines }) => isEmpty(removeLines(lines, viewed(index))));

  /** Reads the changed lines of a stretch, or nothing when its page is not here. */
  const readStretch = (
    { block, from, to }: Stretch,
    text: string | undefined,
    drawn: Layout,
  ): Lines | undefined => {
    if (block.rows === undefined) {
      return from === 0 ? (block.row?.lines ?? noLines) : noLines;
    }

    return text === undefined
      ? undefined
      : linesBetween(readRows(diffOf(block, text), drawn), from, to, block.file.commented);
  };

  const stretchesBetween = (stop: Stop, next: Stop | undefined): readonly Stretch[] => {
    const all = blocks();
    const stretches: Stretch[] = [];

    for (let place = locate(all, stop.block.top); place < all.length; place++) {
      const block = all[place];

      if (block?.index !== stop.block.index || block.page < 0) {
        break;
      }

      const from = rowFrom(stop, block);
      const to = rowFrom(next, block);

      if (to <= 0) {
        break;
      }

      if (block.gap !== undefined) {
        continue;
      }

      stretches.push({ block, from, to });
    }

    return stretches;
  };

  const stretchesOf = (stop: Stop) => {
    const listed = stops.all();

    return stretchesBetween(stop, listed[listed.indexOf(stop) + 1]);
  };

  /** Where a change is once its pages are here, because those can say that it ends sooner. */
  const readStretches = async (stop: Stop): Promise<readonly Stretch[]> => {
    const before = pairings;
    const stretches = stretchesOf(stop);
    const coded = stretches.filter(({ block }) => block.rows !== undefined);
    const pages = coded.map(({ block }) => block.page);

    await Promise.all(pages.map((page) => cache.load(page)));
    pair(pages);

    if (pairings === before) {
      return stretches;
    }

    const now = stops.again(stop);

    return now ? readStretches(now) : [];
  };

  const linesOf = async (stop: Stop): Promise<Lines> => {
    const drawn = layout();
    const stretches = await readStretches(stop);

    const read = stretches.map(async (stretch) => {
      const coded = stretch.block.rows !== undefined;
      const text = coded ? await cache.load(stretch.block.page) : undefined;

      return readStretch(stretch, text, drawn);
    });

    return joinKnown(await Promise.all(read)) ?? noLines;
  };

  const isStopViewed = (stop: Stop) => {
    const { index } = stop.block;

    const left = whole.has(index) ? 0 : parts.get(index)?.left;

    if (left === undefined || left === 0) {
      return left === 0;
    }

    const known = viewed(index);
    let some = false;

    for (const stretch of stretchesOf(stop)) {
      const text = cache.peek(stretch.block.page);
      const lines = readStretch(stretch, text, layout());

      if (lines && !isEmpty(removeLines(lines, known))) {
        return false;
      }

      // The rest of a change is viewed when a part of it is, or it would be several changes.
      some ||= lines !== undefined && !isEmpty(lines);
    }

    return some;
  };

  const rowsIn = async (block: Block) =>
    readRows(diffOf(block, await cache.load(block.page)), layout());

  /** The last changed row of some stretches, and the rows of its page. */
  const lastChanged = async (
    stretches: readonly Stretch[],
  ): Promise<Parameters<typeof rangesBetween>[1] | undefined> => {
    const stretch = stretches.at(-1);

    if (!stretch) {
      return undefined;
    }

    const { block, from, to } = stretch;
    const rows = await rowsIn(block);
    const last = lastChangedRow(rows, from, to);

    // The start of a page can be only the unchanged lines before the next change.
    return last === undefined
      ? lastChanged(stretches.slice(0, -1))
      : { page: block.page, rows, to: last + 1 };
  };

  const hunkInCode = async (stretches: readonly Stretch[]): Promise<Hunk | undefined> => {
    const [first] = stretches;
    const drawn = layout();
    const end = await lastChanged(stretches);

    if (!first || !end) {
      return undefined;
    }

    const start = { page: first.block.page, rows: await rowsIn(first.block), from: first.from };

    return layout() === drawn ? { kind: 'code', ranges: rangesBetween(start, end) } : undefined;
  };

  const hunkOf = async (stop: Stop) => {
    const stretches = await readStretches(stop);

    return stop.block.row ? hunkInProse(stretches) : hunkInCode(stretches);
  };

  const changedOn = ({ block, from, to }: Stretch, rows: ReturnType<typeof readRows>) => {
    const known = viewed(block.index);
    const count = { left: 0, right: 0 };

    return rows.flatMap((row): ChangedLine[] => {
      const side: Side = row.new === undefined ? 'left' : 'right';
      const line = count[side];

      count.left += Number(row.old !== undefined);
      count.right += Number(row.new !== undefined);

      if (!isChanged(row) || row.row < from || row.row >= to) {
        return [];
      }

      const [lines, number] = side === 'left' ? [known.old, row.old] : [known.new, row.new];

      return [
        {
          side,
          page: block.page,
          line,
          top: block.top,
          row: row.row,
          isViewed: number !== undefined && holdsLine(lines, number),
        },
      ];
    });
  };

  const changedOf = async (stretches: readonly Stretch[]) => {
    const coded = stretches.filter(({ block }) => block.rows !== undefined);

    const read = coded.map(async (stretch) => changedOn(stretch, await rowsIn(stretch.block)));

    const changed = await Promise.all(read);

    return changed.flat();
  };

  const changeAt = ({ side, page, line }: Pick<ChangedLine, 'side' | 'page' | 'line'>) => {
    const text = cache.peek(page);
    const block = blocks().find((other) => other.page === page && other.rows !== undefined);

    if (!block || text === undefined) {
      return undefined;
    }

    const row = linesOn(readRows(diffOf(block, text), layout()), side)[line];

    return row && isChanged(row) ? { block, row: row.row } : undefined;
  };

  const endOf = (stop: Stop) => {
    for (const { block, from, to } of stretchesOf(stop).toReversed()) {
      if (block.rows === undefined) {
        if (block.row && isToView(block.row)) {
          return { block, row: 0 };
        }

        continue;
      }

      const text = cache.peek(block.page);

      if (text === undefined) {
        return undefined;
      }

      const rows = readRows(diffOf(block, text), layout());
      const row = lastChangedRow(rows, from, to, block.file.commented);

      if (row !== undefined) {
        return { block, row };
      }
    }

    return undefined;
  };

  const linesInCode = async (selected: Extract<Selected, { kind: 'code' }>) => {
    const drawn = layout();
    const pages = new Set(selected.pages);
    const found: { block: Block; row: number; end: number; lines: Lines }[] = [];

    // Lines that the reader opened are unchanged, so nothing in them can be marked.
    const changed = blocks().filter(
      ({ rows, gap, page }) => rows !== undefined && gap === undefined && pages.has(page),
    );

    const texts = await Promise.all(
      changed.map(async (block) => ({ block, text: await cache.load(block.page) })),
    );

    for (const { block, text } of texts) {
      const { page } = block;
      const rows = readRows(diffOf(block, text), drawn);
      const first = page === selected.first.page ? selected.first : undefined;
      const last = page === selected.last.page ? selected.last : undefined;
      const [from, to] = selectedRows(rows, selected.side, first, last);
      // Only this version is painted as selected, so nothing else is marked.
      const own = linesOn(rows, selected.side);
      const lines = linesBetween(own, from, to);

      if (!isEmpty(lines)) {
        const row = own.find((other) => isChanged(other) && other.row >= from);

        const end = lastChangedRow(own, from, to) ?? from;

        found.push({ block, row: row?.row ?? from, end, lines });
      }
    }

    return found;
  };

  const linesInProse = ({ rows, first, last }: Extract<Selected, { kind: 'prose' }>) =>
    blocks().flatMap((block) => {
      const passage = block.row && documents.loaded.get(block.index)?.passages.get(block.row);
      const inside = passage?.rows === rows && passage.line >= first && passage.line <= last;
      const lines = block.row?.lines;

      return inside && lines && !isEmpty(lines) ? [{ block, row: 0, end: 0, lines }] : [];
    });

  const linesInBlocks = (picked: ReadonlySet<Row>) =>
    blocks().flatMap((block) => {
      const lines = block.row && picked.has(block.row) ? block.row.lines : undefined;

      return lines && !isEmpty(lines) ? [{ block, row: 0, end: 0, lines }] : [];
    });

  const linesInPart = async (part: Selected) => {
    if (part.kind === 'code') {
      return linesInCode(part);
    }

    return part.kind === 'blocks' ? linesInBlocks(new Set(part.blocks)) : linesInProse(part);
  };

  return {
    set: (nextWhole, nextParts) => {
      whole = nextWhole;
      parts = new Map(nextParts.map((part) => [part.index, part]));

      const inPart = nextParts.filter(({ index }) => !whole.has(index));

      const next = new Map(
        inPart.map(({ index, lines }) => {
          const before = partLines.get(index);

          return [index, before && Equal.equals(before, lines) ? before : lines];
        }),
      );

      const isSame = inPart.every(({ index }) => next.get(index) === partLines.get(index));

      if (!isSame || next.size !== partLines.size) {
        partLines = next;
      }
    },
    viewed,
    parts: () => partLines,
    rowsOn,
    pair,
    pairAll(): void {
      pair(paired.keys());
    },
    left: (index) => (whole.has(index) ? undefined : parts.get(index)?.left),
    isViewed,
    isStopViewed,
    linesOf,
    hunkOf,
    changedIn: async (stop) => changedOf(await readStretches(stop)),
    changedBetween: (start, end) => changedOf(stretchesBetween(start, end)),
    changeAt,
    endOf,
    linesIn: async (selected) => {
      const read = await Promise.all(selected.map(linesInPart));
      const found = read.flat().toSorted((a, b) => a.block.top - b.block.top || a.row - b.row);

      const [first] = found;
      const last = found.toSorted((a, b) => a.block.top - b.block.top || a.end - b.end).at(-1);

      if (!first || !last) {
        return undefined;
      }

      const byFile = Map.groupBy(found, ({ block }) => block.index);

      const picked = Array.from(byFile.values()).flatMap((some) => {
        const lines = addLines(...some.map((one) => one.lines));

        return some.slice(0, 1).map(({ block }) => pickIn(block, lines));
      });

      return {
        picked,
        first: { block: first.block, row: first.row },
        last: { block: last.block, row: last.end },
      };
    },
    nextFrom: async (index, change) => {
      const drawn = layout();
      const fileOf = () => stops.all().find(({ block }) => block.index === index)?.block.file;
      const file = fileOf();
      const known = viewed(index);

      const ownStops = () => stops.all().filter(({ block }) => block.index === index);
      const start = ownStops()[change];

      const isDrawnAnew = () => layout() !== drawn || fileOf() !== file || viewed(index) !== known;

      // One at a time, because the first or second one is nearly always the answer.
      const search = async (from: number, tried: number): Promise<number | undefined> => {
        // The stops are made again when a page turns out higher, but keep their numbers.
        const own = ownStops();
        const place = (from + tried) % own.length;
        const other = own[place];

        // Without an answer, nobody may take the rest of the file for viewed.
        if (!other || isPending(other) || isDrawnAnew()) {
          throw new Error('The file is drawn in another way now');
        }

        if (tried === own.length) {
          return undefined;
        }

        const before = pairings;
        const lines = await linesOf(other);

        if (isDrawnAnew()) {
          throw new Error('The file is drawn in another way now');
        }

        if (pairings !== before) {
          const again = start ? stops.numberAt(start) : 0;

          return search(again, 0);
        }

        return isViewed([{ index, lines }]) ? search(from, tried + 1) : place;
      };

      return search(change, 0);
    },
  };
};

/** Marks the selected lines, or the change that was clicked. */
export const markButton = (press: () => void): HTMLButtonElement => {
  const button = buttonElement('icon', '', press);

  button.append(iconElement(icons.check));
  button.classList.add('partButton');
  // Space does the same, so Tab does not have to pass it.
  button.tabIndex = -1;

  return button;
};

/** Starts a comment on the selected lines, or on the change that was clicked. */
export const commentButton = (press: () => void): HTMLButtonElement => {
  const button = buttonElement('icon', '', press);

  button.append(iconElement(icons.comment));
  button.classList.add('partButton');
  button.tabIndex = -1;
  button.ariaLabel = 'Comment';
  setTip(button, 'Comment');

  return button;
};

export const showMark = (
  button: HTMLButtonElement,
  what: 'change' | 'selected lines',
  viewed: boolean,
): void => {
  const action = `Mark ${what} ` + (viewed ? 'as not viewed' : 'as viewed');

  button.ariaLabel = action;
  setTip(button, action);
};
