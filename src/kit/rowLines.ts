import { countLines, linesFrom } from '../lineRanges.ts';
import type { LineRange, Lines } from '../lineRanges.ts';

interface Shown {
  readonly start: number;
  readonly end: number;
  readonly block?: 'ins' | 'del';
  readonly before?: { readonly start: number; readonly end: number };
  readonly changed: boolean;
  lines?: Lines;
}

type Span = readonly [place: number, start: number, end: number];

const oldSpan = ({ start, end, block, before }: Shown) =>
  block === 'del' ? { start, end } : before;

const newSpan = ({ start, end, block }: Shown) => (block === 'del' ? undefined : { start, end });

const spansOf = (rows: readonly Shown[], spanOf: typeof oldSpan) =>
  rows
    .flatMap((row, place): Span[] => {
      const span = row.changed ? spanOf(row) : undefined;

      return span ? [[place, span.start, span.end]] : [];
    })
    .toSorted((a, b) => a[1] - b[1]);

/**
 * Gives each line to the changed row that shows it. A line that no row shows, such as a blank one,
 * goes to the row above it, or below it at the start.
 */
const share = (spans: readonly Span[], ranges: readonly LineRange[]) => {
  const shares = new Map<number, number[]>();
  let place = 0;

  for (const [from, to] of ranges) {
    for (let line = from; line <= to; line++) {
      while ((spans[place + 1]?.[1] ?? Infinity) < line) {
        place++;
      }

      const row = spans[place]?.[0] ?? -1;
      const lines = shares.get(row) ?? [];

      lines.push(line);
      shares.set(row, lines);
    }
  }

  return shares;
};

/** Says which changed lines each changed row of a document stands for. Every line has one row. */
export const assignLines = (rows: readonly Shown[], changed: Lines): void => {
  const old = share(spansOf(rows, oldSpan), changed.old);
  const added = share(spansOf(rows, newSpan), changed.new);
  const spare = linesFrom(old.get(-1) ?? [], added.get(-1) ?? []);
  const first = rows.findIndex((row) => row.changed);

  for (const [place, row] of rows.entries()) {
    if (row.changed) {
      row.lines = linesFrom(old.get(place) ?? [], added.get(place) ?? []);
    }

    // Nothing shows that side, so the first change stands for it.
    if (place === first && countLines(spare) > 0 && row.lines) {
      row.lines = {
        old: [...row.lines.old, ...spare.old],
        new: [...row.lines.new, ...spare.new],
      };
    }
  }
};
