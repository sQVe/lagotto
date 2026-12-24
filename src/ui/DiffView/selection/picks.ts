import type { Row } from '../prose/markdown.ts';
import { cut, isBefore, spanOf } from './codeRange.ts';
import type { CodeRange, LineCopy } from './codeRange.ts';

/** Whole blocks of a document, also those without text, and what copying them gives. */
export interface Blocks {
  readonly kind: 'blocks';
  readonly blocks: readonly Row[];
  readonly text: string;
}

/** Whole lines, of one version or of both. */
export interface PickedCode {
  readonly kind: 'code';
  readonly ranges: readonly CodeRange[];
}

/** All that J and K stop at as one change. */
export type Hunk = PickedCode | Blocks;

/** What the reader picked as one: some lines, or a hunk, less what they took out of it. */
export type Pick = PickedCode | Blocks;

const keepRanges = (
  picks: readonly Pick[],
  keep: (pick: PickedCode) => readonly CodeRange[],
): readonly Pick[] =>
  picks.flatMap((pick) => {
    if (pick.kind === 'blocks') {
      return pick;
    }

    const ranges = keep(pick);

    return ranges.length > 0 ? { kind: 'code' as const, ranges } : [];
  });

const without = (
  range: CodeRange,
  gone: readonly CodeRange[],
  pages: readonly number[],
): readonly CodeRange[] =>
  gone
    .filter(({ side }) => side === range.side)
    .reduce<readonly CodeRange[]>(
      (left, { first, last }) =>
        left.flatMap((one) =>
          cut(
            one,
            { page: first.page, line: first.line - 1 },
            { page: last.page, line: last.line + 1 },
            pages,
          ),
        ),
      [range],
    );

/**
 * Takes a line out of the picks that have the version that was clicked, or gives nothing when none
 * has. An unchanged line goes from both versions, because it is one line.
 */
export const dropLine = (
  picks: readonly Pick[],
  copies: readonly LineCopy[],
  pages: readonly number[],
): readonly Pick[] | undefined => {
  const copyIn = (range: CodeRange) => copies.find(({ side }) => side === range.side);

  const hasClicked = (range: CodeRange) => {
    const copy = copyIn(range);

    return (
      copy?.isClicked === true &&
      !isBefore(copy, range.first, pages) &&
      !isBefore(range.last, copy, pages)
    );
  };

  const has = (pick: Pick) => pick.kind === 'code' && pick.ranges.some(hasClicked);

  const dropFrom = (range: CodeRange) => {
    const copy = copyIn(range);

    if (!copy) {
      return [range];
    }

    const { page, line, isLast } = copy;
    // Otherwise a range with no lines in it could stay behind.
    const next = isLast ? pages[pages.indexOf(page) + 1] : undefined;
    const below = next === undefined ? { page, line: line + 1 } : { page: next, line: 0 };

    return cut(range, { page, line: line - 1 }, below, pages);
  };

  return picks.some(has)
    ? keepRanges(picks, (pick) => (has(pick) ? pick.ranges.flatMap(dropFrom) : pick.ranges))
    : undefined;
};

/** Adds a hunk, or takes it out when all of it is picked. */
export const toggleHunk = (
  picks: readonly Pick[],
  hunk: Hunk,
  pages: readonly number[],
): readonly Pick[] => {
  if (hunk.kind === 'blocks') {
    const others = picks.filter(
      (pick) => pick.kind === 'code' || !pick.blocks.some((row) => hunk.blocks.includes(row)),
    );

    return others.length < picks.length ? others : [...picks, hunk];
  }

  const picked = picks.flatMap((pick) => (pick.kind === 'code' ? pick.ranges : []));
  const isPicked = hunk.ranges.every((range) => without(range, picked, pages).length === 0);

  return isPicked
    ? keepRanges(picks, ({ ranges }) =>
        ranges.flatMap((range) => without(range, hunk.ranges, pages)),
      )
    : [...picks, hunk];
};

/** Whether the picks are just this hunk or line, so that a click on it again takes it away. */
export const isOnlyPick = (picks: readonly Pick[], hunk: Hunk, pages: readonly number[]): boolean =>
  toggleHunk(picks, hunk, pages).length === 0;

export const pickLines = (
  from: CodeRange,
  to: CodeRange,
  pages: readonly number[],
): PickedCode => ({ kind: 'code', ranges: [spanOf(from, to, pages)] });
