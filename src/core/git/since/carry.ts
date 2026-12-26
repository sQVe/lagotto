import { addLines, countLines, noLines, removeLines, sharedLines } from '../../lineRanges.ts';
import type { LineRange, Lines } from '../../lineRanges.ts';
import type { ShownLinesComment } from '../../review.ts';
import type { LineMap } from './lineMap.ts';

/** A file as the whole review shows it, and as the comparison does. */
export interface Carried {
  /** The changed lines of the whole review, or none for a file that it lacks. */
  readonly whole: Lines;
  /** The changed lines of the comparison. */
  readonly since: Lines;
  /** Where the lines of the base went, unless the file has no old version in both. */
  readonly map?: LineMap | undefined;
}

type LinesComment = typeof ShownLinesComment.Type;

/** The lines of the comparison that change in the whole review too, by their numbers there. */
export const linesInWhole = ({ whole, map }: Carried, lines: Lines): Lines =>
  sharedLines(whole, { old: map?.toBefore(lines.old) ?? [], new: lines.new });

/** The lines of the comparison that are viewed in the whole review, or seen in the comparison only. */
export const viewedSince = (
  { whole, since, map }: Carried,
  viewed: Lines,
  seen: Lines = noLines,
): Lines => {
  const known = sharedLines(whole, viewed);
  const here = { old: map?.toAfter(known.old) ?? [], new: known.new };

  return sharedLines(since, addLines(here, seen));
};

export const linesLeft = (all: Lines, viewed: Lines): number =>
  countLines(removeLines(all, viewed));

const countIn = (ranges: readonly LineRange[]) =>
  ranges.reduce((total, [from, to]) => total + to - from + 1, 0);

/** Cuts changed lines into edits: the removed lines at a place, and those that came there. */
const cutEdits = ({ old, new: added }: Lines): Lines[] => {
  const edits: Lines[] = [];
  let removed = 0;
  let next = 0;
  /** How far down the unchanged lines have moved so far. */
  let moved = 0;

  while (removed < old.length || next < added.length) {
    const gone = old[removed];
    const come = added[next];
    const left = gone ? gone[0] + moved : Infinity;
    const right = come ? come[0] : Infinity;

    const edit: Lines = {
      old: gone && left <= right ? [gone] : [],
      new: come && right <= left ? [come] : [],
    };

    edits.push(edit);
    moved += countIn(edit.new) - countIn(edit.old);
    removed += edit.old.length;
    next += edit.new.length;
  }

  return edits;
};

/** The edits of the comparison of which the whole review shows some lines, all of them viewed. */
export const viewedEdits = (file: Carried, edited: Lines, viewed: Lines): Lines => {
  const edits = cutEdits(edited).filter((edit) => {
    const shown = linesInWhole(file, edit);

    return countLines(shown) > 0 && linesLeft(shown, viewed) === 0;
  });

  return addLines(...edits);
};

/**
 * Moves a comment of the whole review to the comparison. The new version is the same in both. When
 * all its lines were gone by then, it goes to `near`, the line above them that is still there. Without
 * code, its lines did not change and are at `near`.
 */
export const commentSince = (
  comment: LinesComment,
  { map, since }: Pick<Carried, 'map' | 'since'>,
  gone: { readonly near: Lines; readonly code?: readonly string[] },
): LinesComment => {
  const { characters, ...rest } = comment;
  const { lines, under } = comment;
  const { old } = sharedLines(since, { old: map?.toAfter(lines.old) ?? [], new: [] });
  const kept = { old, new: lines.new };
  const left = countLines(kept);

  if (left === 0) {
    const side = gone.near.new.length > 0 ? 'new' : 'old';

    const was = comment.was ?? gone.code;
    const same = characters ? { characters } : {};

    return { ...rest, lines: gone.near, under: side, ...(was ? { was } : same) };
  }

  const isWhole = left === countLines(lines);
  const other = under === 'old' ? 'new' : 'old';

  return {
    ...rest,
    ...(characters && isWhole ? { characters } : {}),
    lines: kept,
    under: kept[under].length > 0 ? under : other,
  };
};
