import type { LineRange } from '../../../core/lineRanges.ts';
import { newSpan, oldSpan } from '../layout/rowLines.ts';
import type { Row } from '../prose/markdown.ts';
import type { Comment, Covered } from './lines.ts';
import { tiesOn } from './ties.ts';
import type { Ties } from './ties.ts';
import { cutWords, wordsIn } from './words.ts';
import type { Cut } from './words.ts';

type Version = Covered['under'];

/** Where a comment goes among the rows of a rendered document. */
interface Place {
  /** The row that it sits under. */
  readonly at: number;
  /** The rows that show its lines. None when all of them are hidden. */
  readonly about: readonly number[];
}

/** How the joining lines look beside a row, and whether the comment in use is about it. */
export interface RowMark extends Ties {
  readonly isAbout: boolean;
}

const versions = ['old', 'new'] as const;

const versionOf = (row: Row): Version => (row.block === 'del' ? 'old' : 'new');

/** The lines of a version that a row shows. Hidden rows show none. */
const linesIn = (row: Row, version: Version): LineRange | undefined => {
  const isHidden = row.gap !== undefined || row.parts.length === 0;
  const span = version === 'old' ? oldSpan(row) : newSpan(row);

  return span && !isHidden ? [span.start + 1, span.end] : undefined;
};

/** Lines between two rows that no row shows, such as blank ones, belong to both. */
const rangesOf = (rows: readonly Row[], picked: ReadonlySet<Row>, version: Version) => {
  const ranges: LineRange[] = [];
  let isOpen = false;

  for (const row of rows) {
    const own = linesIn(row, version);
    const isPicked = picked.has(row) && versionOf(row) === version;

    if (own && isPicked) {
      const above = isOpen ? ranges.pop() : undefined;

      ranges.push([above?.[0] ?? own[0], own[1]]);
      isOpen = true;
    } else if (own ?? row.gap) {
      isOpen = false;
    }
  }

  return ranges;
};

/**
 * Says what a comment on some rows is about. A deleted row counts as old, every other as new. A cut
 * leaves out what is before it in the first row, and after it in the last one.
 */
export const coverRows = (
  rows: readonly Row[],
  picked: ReadonlySet<Row>,
  cut?: Cut,
): Covered | undefined => {
  const shown = rows.filter((row) => picked.has(row) && linesIn(row, versionOf(row)) !== undefined);
  const last = shown.at(-1);

  if (!last) {
    return undefined;
  }

  const whole: Covered = {
    lines: { old: rangesOf(rows, picked, 'old'), new: rangesOf(rows, picked, 'new') },
    under: versionOf(last),
  };

  return (cut && cutWords(shown, whole, cut)) ?? whole;
};

const overlaps = (own: LineRange | undefined, ranges: readonly LineRange[]) =>
  own !== undefined && ranges.some(([from, to]) => from <= own[1] && to >= own[0]);

/** Finds the row that a comment sits under. Without a row that shows its lines, it is the one above. */
export const placeInRows = (rows: readonly Row[], { lines, under }: Covered): Place | undefined => {
  const about = Array.from(rows.keys()).filter((at) => {
    const row = rows[at];

    return versions.some((version) => overlaps(row && linesIn(row, version), lines[version]));
  });

  const last = lines[under].at(-1)?.[1] ?? 0;
  const starts = rows.map((row) => linesIn(row, under)?.[0]);
  const above = starts.findLastIndex((start) => start !== undefined && start <= last);
  const near = above === -1 ? rows.findIndex((row) => row.parts.length > 0) : above;
  const at = about.at(-1) ?? near;

  return at === -1 ? undefined : { at, about };
};

/** Finds the joining lines beside the rows of a document. */
export const markRows = (
  rows: readonly Row[],
  comments: readonly Comment[],
  lit: string | undefined,
): readonly RowMark[] => {
  const placed = comments.map((comment) => {
    const about = placeInRows(rows, comment)?.about ?? [];

    // Counting rows instead of lines makes a document a single column.
    return {
      id: comment.id,
      lines: { old: [], new: about.map((at): LineRange => [at + 1, at + 1]) },
    };
  });

  const ties = tiesOn(
    rows.map((_, at) => ({ new: at + 1 })),
    placed,
    lit,
  );

  const current = placed.find(({ id }) => id === lit)?.lines.new ?? [];
  const inUse = comments.find(({ id }) => id === lit);

  // Words light up by themselves.
  const hasWords = (row: Row | undefined) =>
    row !== undefined && inUse !== undefined && wordsIn(row, inUse).length > 0;

  return ties.map(({ beside, below }, at) => ({
    beside,
    below,
    isAbout: overlaps([at + 1, at + 1], current) && !hasWords(rows[at]),
  }));
};
