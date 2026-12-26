import { Schema } from 'effect';

/** The first and the last line of a range. */
export const LineRange = Schema.Tuple([Schema.Int, Schema.Int]);

export type LineRange = typeof LineRange.Type;

export const LineRanges = Schema.Array(LineRange).check(
  Schema.makeFilter((ranges) =>
    ranges.every(([from, to], place) => from > (ranges[place - 1]?.[1] ?? -1) && from <= to),
  ),
);

export const Lines = Schema.Struct({
  old: LineRanges,
  new: LineRanges,
});

export type Lines = typeof Lines.Type;

const last = 2_147_483_647;

export const noLines: Lines = { old: [], new: [] };

export const everyLine: Lines = { old: [[1, last]], new: [[1, last]] };

const join = (ranges: readonly LineRange[]) => {
  const joined: LineRange[] = [];

  for (const [from, to] of ranges.toSorted((a, b) => a[0] - b[0])) {
    const previous = joined.at(-1);

    if (previous && from <= previous[1] + 1) {
      joined[joined.length - 1] = [previous[0], Math.max(previous[1], to)];
    } else {
      joined.push([from, to]);
    }
  }

  return joined;
};

const cut = (ranges: readonly LineRange[], removed: readonly LineRange[]) => {
  const kept: LineRange[] = [];
  let next = 0;

  for (const [from, to] of ranges) {
    let start = from;

    while ((removed[next]?.[1] ?? Infinity) < from) {
      next++;
    }

    for (let place = next; (removed[place]?.[0] ?? Infinity) <= to; place++) {
      const [first, end] = removed[place] ?? [start, start];

      if (first > start) {
        kept.push([start, first - 1]);
      }

      start = Math.max(start, end + 1);
    }

    if (start <= to) {
      kept.push([start, to]);
    }
  }

  return kept;
};

export const addLines = (...all: readonly Lines[]): Lines => ({
  old: join(all.flatMap((lines) => lines.old)),
  new: join(all.flatMap((lines) => lines.new)),
});

export const removeLines = (lines: Lines, removed: Lines): Lines => ({
  old: cut(lines.old, removed.old),
  new: cut(lines.new, removed.new),
});

/** The lines that are in both. */
export const sharedLines = (one: Lines, other: Lines): Lines =>
  removeLines(one, removeLines(one, other));

export const countLines = (lines: Lines): number =>
  [...lines.old, ...lines.new].reduce((total, [from, to]) => total + to - from + 1, 0);

const rangesOf = (numbers: readonly number[]) => {
  const ranges: [number, number][] = [];

  for (const line of numbers) {
    const previous = ranges.at(-1);

    if (previous?.[1] === line - 1) {
      previous[1] = line;
    } else {
      ranges.push([line, line]);
    }
  }

  return ranges;
};

/** The lines of each version, from their numbers in rising order. */
export const linesFrom = (old: readonly number[], added: readonly number[]): Lines => ({
  old: rangesOf(old),
  new: rangesOf(added),
});

/** Whether a line is in ranges that are in order. */
export const holdsLine = (ranges: readonly LineRange[], line: number): boolean => {
  let low = 0;
  let high = ranges.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);

    if ((ranges[middle]?.[1] ?? Infinity) < line) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return (ranges[low]?.[0] ?? Infinity) <= line;
};
