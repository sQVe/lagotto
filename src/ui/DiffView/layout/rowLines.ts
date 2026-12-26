import { linesFrom } from '../../../core/lineRanges.ts';
import type { LineRange, Lines } from '../../../core/lineRanges.ts';

interface Shown {
  readonly start: number;
  readonly end: number;
  readonly block?: 'ins' | 'del';
  readonly before?: { readonly start: number; readonly end: number };
  readonly changed: boolean;
  readonly commented?: boolean;
  lines?: Lines;
}

type Span = readonly [place: number, start: number, end: number];

/** Whether the reader has to view a row: it changed, or a comment is about it. */
export const isToView = ({ changed, commented = false }: Shown): boolean => changed || commented;

/** The lines of the old version that a row shows. The first number is one less than its line. */
export const oldSpan = ({ start, end, block, before }: Shown): Shown['before'] =>
  block === 'del' ? { start, end } : before;

export const newSpan = ({ start, end, block }: Shown): Shown['before'] =>
  block === 'del' ? undefined : { start, end };

const spansOf = (rows: readonly Shown[], spanOf: typeof oldSpan) =>
  rows
    .flatMap((row, place): Span[] => {
      const span = row.changed ? spanOf(row) : undefined;

      return span ? [[place, span.start, span.end]] : [];
    })
    .toSorted((a, b) => a[1] - b[1]);

/**
 * Gives each line to the changed row that shows it. A line that no row shows, such as a blank one,
 * goes to a row beside it in the same edit. Without one, only a mark on the whole file covers it.
 */
const share = (spans: readonly Span[], ranges: readonly LineRange[]) => {
  const shares = new Map<number, number[]>();
  let place = 0;

  for (const [from, to] of ranges) {
    for (let line = from; line <= to; line++) {
      while ((spans[place + 1]?.[1] ?? Infinity) < line) {
        place++;
      }

      const near = [spans[place], spans[place + 1]];
      const row = near.find((span) => span !== undefined && span[1] < to && span[2] >= from)?.[0];

      if (row !== undefined) {
        shares.set(row, [...(shares.get(row) ?? []), line]);
      }
    }
  }

  return shares;
};

/** Says which changed lines each changed row of a document stands for. No line has two rows. */
export const assignLines = (rows: readonly Shown[], changed: Lines): void => {
  const old = share(spansOf(rows, oldSpan), changed.old);
  const added = share(spansOf(rows, newSpan), changed.new);

  for (const [place, row] of rows.entries()) {
    if (row.changed) {
      row.lines = linesFrom(old.get(place) ?? [], added.get(place) ?? []);
    }
  }
};
