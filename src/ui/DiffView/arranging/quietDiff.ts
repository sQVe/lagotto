import { Struct } from 'effect';

import type { Gaps } from '../gaps/gaps.ts';
import { countStarts, pagesIn } from '../layout/place.ts';
import type { Layout, Place, Side } from '../layout/place.ts';
import type { Block, FileEntry } from '../layout/reviewLayout.ts';

/** A page or a row of hidden lines, with its first old and new line. */
interface Stretch {
  /** Nothing for hidden lines at the end of a file whose length is not known yet. */
  readonly block: Block | undefined;
  readonly left: number;
  readonly right: number;
}

/** A file as its diff without whitespace changes shows it, or as it is when it has none. */
export const withoutWhitespace = (file: FileEntry): FileEntry => {
  const { quiet } = file;

  return quiet
    ? {
        ...Struct.omit(file, ['breaks', 'stops', 'edits', 'unified', 'gaps', 'moves', 'commented']),
        ...Struct.omit(quiet, ['starts']),
        isQuiet: true,
      }
    : file;
};

/** Says for each block of a file which lines it starts with. */
export const stretchesIn = (
  blocks: readonly Block[],
  index: number,
  layout: Layout,
  gaps: Gaps,
): readonly Stretch[] => {
  const own = blocks.filter((block) => block.index === index && block.page >= 0);
  const starts = own[0] ? countStarts(own[0].file, layout) : [];

  const linesOf = (block: Block) => {
    if (block.gap === undefined) {
      const { first } = pagesIn(block.file, layout);
      const [old, next] = starts[block.page - first] ?? [];

      return { old, next };
    }

    return block.rows === undefined
      ? gaps.partsOf(index, block.gap).hidden
      : gaps.openedAt(block.page);
  };

  const stretches = own.flatMap((block): Stretch[] => {
    const { old, next } = linesOf(block) ?? {};

    return old === undefined || next === undefined ? [] : [{ block, left: old, right: next }];
  });

  const all = own[0]?.file.gaps ?? [];
  const end = all.at(-1);
  const isEndDrawn = own.some(({ gap }) => gap === all.length - 1);

  return end && !isEndDrawn
    ? [...stretches, { block: undefined, left: end[0], right: end[1] }]
    : stretches;
};

/** The number of a line in its version of the file. */
export const numberOf = (
  stretches: readonly Stretch[],
  { page, side, line }: Place,
): number | undefined => {
  const own = stretches.find(({ block }) => block?.rows !== undefined && block.page === page);

  return own ? own[side] + line : undefined;
};

/** The first page of code from a place on. */
export const codeFrom = (stretches: readonly Stretch[], place: number): Stretch | undefined =>
  stretches.slice(Math.max(0, place)).find(({ block }) => block?.rows !== undefined);

/**
 * Finds the page that holds a line, or `next`, the first page after the hidden lines that it is
 * among.
 */
export const blockWith = (
  stretches: readonly Stretch[],
  side: Side,
  number: number,
): { block: Block | undefined; line: number; next: Block | undefined } | undefined => {
  const place = stretches.findLastIndex((stretch) => stretch[side] <= number);
  const own = stretches[place];

  if (own?.block?.rows !== undefined) {
    // A page can be one row of text instead of code.
    const line = Math.min(number - own[side], own.block.rows - 1);

    return { block: own.block, line, next: undefined };
  }

  return own && { block: own.block, line: 0, next: codeFrom(stretches, place)?.block };
};

/** Where a line is drawn, or the code closest to it when it is hidden. */
export const closestCode = (
  stretches: readonly Stretch[],
  side: Side,
  number: number,
): Place | undefined => {
  const found = blockWith(stretches, side, number);
  const shown = found?.next ?? found?.block;

  if (found && shown?.rows !== undefined) {
    return { page: shown.page, side, line: found.next ? 0 : found.line };
  }

  // Nothing is drawn below the last hidden lines.
  const last = stretches.findLast(({ block }) => block?.rows !== undefined)?.block;

  return found && last?.rows !== undefined
    ? { page: last.page, side, line: last.rows - 1 }
    : undefined;
};
