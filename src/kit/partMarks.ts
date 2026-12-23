import { addLines, countLines, everyLine, noLines, removeLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import { buttonElement } from './button.ts';
import { isChanged, joinKnown, linesBetween, readRows, selectedRows } from './changedRows.ts';
import { iconElement } from './iconElement.ts';
import { icons } from './icons.ts';
import type { PageCache } from './pageCache.ts';
import type { PageRenderer } from './pageRenderer.ts';
import type { Layout } from './place.ts';
import { plural } from './plural.ts';
import { locate } from './reviewLayout.ts';
import type { Block, Documents } from './reviewLayout.ts';
import type { Selected } from './selection.ts';
import { isPending, rowFrom } from './stops.ts';
import type { Stop } from './stops.ts';

/** A file of which only some changed lines are viewed. */
export interface Part {
  readonly index: number;
  readonly lines: Lines;
  readonly left: number;
}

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

/** The lines that a selection touches, and where the first of them is. */
export interface PickedLines {
  readonly picked: readonly Picked[];
  readonly first: { readonly block: Block; readonly row: number };
}

interface Context {
  readonly documents: Documents;
  readonly cache: PageCache;
  readonly diffOf: PageRenderer['diffOf'];
  readonly blocks: () => Block[];
  readonly stops: () => readonly Stop[];
  readonly layout: () => Layout;
}

export interface PartMarks {
  readonly set: (viewed: ReadonlySet<number>, parts: readonly Part[]) => void;
  readonly viewed: (index: number) => Lines;
  /** How many changed lines are left of a file that is viewed in part. */
  readonly left: (index: number) => number | undefined;
  readonly isViewed: (picked: readonly Picked[]) => boolean;
  /** A missing page counts as unviewed unless the file has nothing left to view. */
  readonly isStopViewed: (stop: Stop) => boolean;
  readonly linesOf: (stop: Stop) => Promise<Lines>;
  readonly linesIn: (selected: Selected) => Promise<PickedLines | undefined>;
  /**
   * The next change of the same file that is not fully viewed, counted from the first one. Fails
   * when the file is drawn in another way meanwhile.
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

export const partMarks = ({
  documents,
  cache,
  diffOf,
  blocks,
  stops,
  layout,
}: Context): PartMarks => {
  let whole: ReadonlySet<number> = new Set();
  let parts = new Map<number, Part>();

  const viewed = (index: number) =>
    whole.has(index) ? everyLine : (parts.get(index)?.lines ?? noLines);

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
      : linesBetween(readRows(diffOf(block, text), drawn), from, to);
  };

  const stretchesOf = (stop: Stop): readonly Stretch[] => {
    const all = blocks();
    const listed = stops();
    const next = listed[listed.indexOf(stop) + 1];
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

  const linesOf = async (stop: Stop) => {
    const drawn = layout();

    const read = stretchesOf(stop).map(async (stretch) => {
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

      if (!lines || !isEmpty(removeLines(lines, known))) {
        return false;
      }

      some ||= !isEmpty(lines);
    }

    return some;
  };

  const linesInCode = async (selected: Extract<Selected, { kind: 'code' }>) => {
    const drawn = layout();
    const pages = new Set(selected.pages);
    const found: { block: Block; row: number; lines: Lines }[] = [];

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
      const lines = linesBetween(rows, from, to);

      if (!isEmpty(lines)) {
        const row = rows.find((other) => isChanged(other) && other.row >= from);

        found.push({ block, row: row?.row ?? from, lines });
      }
    }

    return found;
  };

  const linesInProse = ({ rows, first, last }: Extract<Selected, { kind: 'prose' }>) =>
    blocks().flatMap((block) => {
      const passage = block.row && documents.loaded.get(block.index)?.passages.get(block.row);
      const inside = passage?.rows === rows && passage.line >= first && passage.line <= last;
      const lines = block.row?.lines;

      return inside && lines && !isEmpty(lines) ? [{ block, row: 0, lines }] : [];
    });

  return {
    set: (nextWhole, nextParts) => {
      whole = nextWhole;
      parts = new Map(nextParts.map((part) => [part.index, part]));
    },
    viewed,
    left: (index) => (whole.has(index) ? undefined : parts.get(index)?.left),
    isViewed,
    isStopViewed,
    linesOf,
    linesIn: async (selected) => {
      const found = selected.kind === 'code' ? await linesInCode(selected) : linesInProse(selected);

      const [first] = found;

      if (!first) {
        return undefined;
      }

      const byFile = Map.groupBy(found, ({ block }) => block.index);

      const picked = Array.from(byFile.values()).flatMap((some) => {
        const lines = addLines(...some.map((one) => one.lines));

        return some.slice(0, 1).map(({ block }) => pickIn(block, lines));
      });

      return { picked, first: { block: first.block, row: first.row } };
    },
    nextFrom: async (index, change) => {
      const drawn = layout();
      const fileOf = () => stops().find(({ block }) => block.index === index)?.block.file;
      const file = fileOf();

      const isDrawnAnew = () => layout() !== drawn || fileOf() !== file;

      // One at a time, because the first or second one is nearly always the answer.
      const search = async (tried: number): Promise<number | undefined> => {
        // The stops are made again when a page turns out higher, but keep their numbers.
        const own = stops().filter(({ block }) => block.index === index);
        const place = (change + tried) % own.length;
        const other = own[place];

        // Without an answer, nobody may take the rest of the file for viewed.
        if (!other || isPending(other) || isDrawnAnew()) {
          throw new Error('The file is drawn in another way now');
        }

        if (tried === own.length) {
          return undefined;
        }

        const lines = await linesOf(other);

        if (isDrawnAnew()) {
          throw new Error('The file is drawn in another way now');
        }

        return isViewed([{ index, lines }]) ? search(tried + 1) : place;
      };

      return search(0);
    },
  };
};

export const describeLines = (lines: number, viewed: boolean): string =>
  viewed ? 'Unmark ' + plural(lines, 'line') : 'Mark ' + plural(lines, 'line') + ' viewed';

/** Marks the lines that are selected. */
export const linesButton = (press: () => void): HTMLButtonElement => {
  const button = buttonElement('small', '', press);

  button.classList.add('partButton');
  // Shift+Space does the same, so Tab does not have to pass every change.
  button.tabIndex = -1;

  return button;
};

/** Marks one change, in place of its sign or its first line number. */
export const changeButton = (press: () => void): HTMLButtonElement => {
  const button = buttonElement('icon', '', press);

  button.append(iconElement(icons.check));
  button.classList.add('partButton', 'changeButton');
  button.tabIndex = -1;

  return button;
};
