import { addLines, countLines, everyLine, noLines, removeLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import { buttonElement } from './button.ts';
import { isChanged, joinKnown, linesBetween, readRows, selectedRows } from './changedRows.ts';
import type { PageCache } from './pageCache.ts';
import type { Layout } from './place.ts';
import { plural } from './plural.ts';
import { locate } from './reviewLayout.ts';
import type { Block, Documents, FileEntry } from './reviewLayout.ts';
import type { Selected } from './selection.ts';
import { rowFrom } from './stops.ts';
import type { Stop } from './stops.ts';

/** A file of which only some changed lines are viewed. */
export interface Part {
  readonly index: number;
  readonly lines: Lines;
  readonly left: number;
}

/** Changed lines of one file. */
export interface Picked {
  readonly index: number;
  readonly lines: Lines;
}

/** Rows of a block that belong together. */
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
  readonly files: readonly FileEntry[];
  readonly documents: Documents;
  readonly cache: PageCache;
  readonly blocks: () => Block[];
  readonly stops: () => readonly Stop[];
  readonly layout: () => Layout;
}

export interface PartMarks {
  readonly set: (viewed: ReadonlySet<number>, parts: readonly Part[]) => void;
  /** What is viewed of a file. */
  readonly viewed: (index: number) => Lines;
  /** How many changed lines are left of a file that is viewed in part. */
  readonly left: (index: number) => number | undefined;
  /** Takes over marks before they come back from the review. */
  readonly expect: (picked: readonly Picked[], adding: boolean) => void;
  readonly isViewed: (picked: readonly Picked[]) => boolean;
  /** Whether a change is viewed, as far as its pages are here. */
  readonly isStopViewed: (stop: Stop) => boolean;
  readonly linesOf: (stop: Stop) => Promise<Lines>;
  readonly linesIn: (selected: Selected) => Promise<PickedLines | undefined>;
  /** The next change of the same file that is not fully viewed, counted from the first one. */
  readonly nextFrom: (stop: Stop) => Promise<number | undefined>;
}

const isEmpty = (lines: Lines) => countLines(lines) === 0;

/** Reads the changed lines of a stretch, or nothing when its page is not here. */
const readStretch = (
  { block, from, to }: Stretch,
  text: string | undefined,
  layout: Layout,
): Lines | undefined => {
  if (block.rows === undefined) {
    return from === 0 ? (block.row?.lines ?? noLines) : noLines;
  }

  return text === undefined ? undefined : linesBetween(readRows(text, layout), from, to);
};

export const partMarks = ({
  files,
  documents,
  cache,
  blocks,
  stops,
  layout,
}: Context): PartMarks => {
  let whole: ReadonlySet<number> = new Set();
  let parts = new Map<number, Part>();

  const viewed = (index: number) =>
    whole.has(index) ? everyLine : (parts.get(index)?.lines ?? noLines);

  const totalOf = (index: number) => {
    const file = files[index];

    return (file?.additions ?? 0) + (file?.deletions ?? 0);
  };

  const isViewed = (picked: readonly Picked[]) =>
    picked.every(({ index, lines }) => isEmpty(removeLines(lines, viewed(index))));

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
      const lines = readStretch(stretch, cache.peek(stretch.block.page), layout());

      if (!lines || !isEmpty(removeLines(lines, known))) {
        return false;
      }

      some ||= !isEmpty(lines);
    }

    return some;
  };

  const linesInCode = async (selected: Extract<Selected, { kind: 'code' }>) => {
    const drawn = layout();
    const all = blocks();
    const found: { block: Block; row: number; lines: Lines }[] = [];

    const texts = await Promise.all(
      selected.pages.map(async (page) => ({ page, text: await cache.load(page) })),
    );

    for (const { page, text } of texts) {
      const block = all.find((other) => other.rows !== undefined && other.page === page);
      const rows = readRows(text, drawn);
      const first = page === selected.first.page ? selected.first : undefined;
      const last = page === selected.last.page ? selected.last : undefined;
      const [from, to] = selectedRows(rows, selected.side, first, last);
      const lines = linesBetween(rows, from, to);

      if (block && !isEmpty(lines)) {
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
    expect: (picked, adding) => {
      for (const { index, lines } of picked) {
        const known = viewed(index);
        const next = adding ? addLines(known, lines) : removeLines(known, lines);
        const missing = countLines(removeLines(lines, known));
        const gone = countLines(lines) - missing;
        const before = whole.has(index) ? 0 : (parts.get(index)?.left ?? totalOf(index));
        const left = adding ? before - missing : before + gone;

        whole = new Set([...whole].filter((other) => other !== index));
        parts.set(index, { index, lines: next, left });
      }
    },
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

      const picked = Array.from(byFile, ([index, some]) => ({
        index,
        lines: addLines(...some.map(({ lines }) => lines)),
      }));

      return { picked, first: { block: first.block, row: first.row } };
    },
    nextFrom: async (stop) => {
      const own = stops().filter(({ block }) => block.index === stop.block.index);
      const place = own.indexOf(stop);

      const others = [...own.slice(place), ...own.slice(0, place)];

      // One at a time, because the first or second one is nearly always the answer.
      const search = async (tried: number): Promise<number | undefined> => {
        const other = others[tried];

        if (!other) {
          return undefined;
        }

        const lines = await linesOf(other);
        const isDone = isViewed([{ index: other.block.index, lines }]);

        return isDone ? search(tried + 1) : own.indexOf(other);
      };

      return search(0);
    },
  };
};

/** What a button for some lines says. */
export const describePart = (lines: number | undefined, viewed: boolean): string => {
  if (lines === undefined) {
    return viewed ? '✓ Viewed' : 'Mark viewed';
  }

  return viewed ? 'Unmark ' + plural(lines, 'line') : 'Mark ' + plural(lines, 'line') + ' viewed';
};

export const partButton = (press: () => void): HTMLButtonElement => {
  const button = buttonElement('small', '', press);

  button.classList.add('partButton');
  // Shift+Space does the same, so Tab does not have to pass every change.
  button.tabIndex = -1;

  return button;
};
