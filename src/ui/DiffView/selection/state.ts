import type { Side } from '../layout/place.ts';
import { inOrder, wholeLines } from './codeRange.ts';
import type { CodeRange, Point } from './codeRange.ts';
import { proseCopy } from './passage.ts';
import type { Endpoint } from './passage.ts';
import type { Pick } from './picks.ts';
import { pickRows, rowsAt } from './rowRanges.ts';
import type { RowRange } from './rowRanges.ts';

export type SelectionState =
  | { kind: 'code'; anchor: Point; focus: Point; side: Side; dragging: boolean }
  | { kind: 'prose'; anchor: Endpoint; focus: Endpoint; dragging: boolean }
  /** Whole lines and blocks. A drag stretches the last pick from the anchor. */
  | { kind: 'whole'; picks: readonly Pick[]; anchor?: RowRange; dragging: boolean };

const isEmpty = (a: Point, b: Point) =>
  a.page === b.page && a.line === b.line && a.offset === b.offset;

/** The selected code. */
export const rangesOf = (
  selected: SelectionState | undefined,
  pages: readonly number[],
): readonly CodeRange[] => {
  if (selected?.kind === 'whole') {
    return selected.picks.flatMap((pick) => (pick.kind === 'code' ? pick.ranges : []));
  }

  if (selected?.kind !== 'code') {
    return [];
  }

  const [first, last] = inOrder(selected.anchor, selected.focus, pages);

  return [{ side: selected.side, first, last }];
};

export const hasText = (selected: SelectionState | undefined): boolean => {
  if (selected?.kind === 'whole') {
    return true;
  }

  if (selected?.kind === 'prose') {
    return proseCopy(selected.anchor, selected.focus) !== undefined;
  }

  return selected !== undefined && !isEmpty(selected.anchor, selected.focus);
};

/** What another pick is added to. Selected code counts as whole lines from then on. */
export const picksOf = (
  selected: SelectionState | undefined,
  pages: readonly number[],
  node: HTMLElement,
): readonly Pick[] => {
  if (selected?.kind === 'whole') {
    return selected.picks;
  }

  if (selected?.kind !== 'code' || !hasText(selected)) {
    return [];
  }

  return rangesOf(selected, pages).map(({ side, first, last }) => {
    const rows = rowsAt(node, wholeLines(side, first, last), pages);

    return pickRows(rows, rows, pages);
  });
};

/** The rows that a selection stretches from, when the reader goes on with Shift. */
export const startOf = (
  selected: SelectionState | undefined,
  sides: readonly Side[],
  pages: readonly number[],
  node: HTMLElement,
): RowRange | undefined => {
  if (selected?.kind === 'whole' && selected.anchor) {
    return selected.anchor;
  }

  const pick = picksOf(selected, pages, node).at(-1);
  const ranges = pick?.kind === 'code' ? pick.ranges : [];

  const own = sides.flatMap((side) => ranges.find((range) => range.side === side) ?? []);

  return own.length > 0 ? own : ranges.slice(0, 1);
};

/** The line where a selection started, when the reader made it from one end to the other. */
export const anchorOf = (selected: SelectionState | undefined): RowRange | undefined => {
  if (selected?.kind === 'code') {
    return [wholeLines(selected.side, selected.anchor, selected.anchor)];
  }

  return selected?.kind === 'whole' ? selected.anchor : undefined;
};
