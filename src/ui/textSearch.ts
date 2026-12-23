import type { Found } from '../core/review.ts';
import { plural } from '../kit/plural.ts';
import { isSearchable } from '../textPattern.ts';

type Lines = (typeof Found.Type)['lines'];

export interface FoundFile {
  readonly file: number;
  readonly count: number;
  /** Its lines, with their places among all of them. */
  readonly rows: readonly { readonly row: number; readonly line: Lines[number] }[];
}

interface Search {
  readonly mode: 'name' | 'text';
  readonly query: string;
}

/** A file opens in the list of matches when it has fewer, so that a lock file cannot bury the rest. */
const many = 10;

export const isTextSearch = ({ mode, query }: Search): boolean =>
  mode === 'text' && isSearchable(query);

export const countMatches = (lines: Lines): number =>
  lines.reduce((total, { count }) => total + count, 0);

/** The line that holds a match, and which one of its matches it is. Both count from 0. */
export const matchAt = (
  lines: Lines,
  at: number,
): { readonly row: number; readonly nth: number } | undefined => {
  let before = 0;

  for (const [row, { count }] of lines.entries()) {
    if (at < before + count) {
      return { row, nth: at - before };
    }

    before += count;
  }

  return undefined;
};

/** The first match of a line. */
export const matchIn = (lines: Lines, row: number): number => countMatches(lines.slice(0, row));

/** Where a match is among other lines that hold the same text, if it is there. */
export const sameMatch = (lines: Lines, at: number, others: Lines): number | undefined => {
  const place = matchAt(lines, at);
  const line = place && lines[place.row];

  const row = others.findIndex(
    (other) => other.file === line?.file && other.line === line.line && other.kind === line.kind,
  );

  const kept = others[row];

  // The limit can leave out the last matches of a line.
  return place && kept ? matchIn(others, row) + Math.min(place.nth, kept.count - 1) : undefined;
};

/** The first match at or after a file, or the very first one when there is none. */
export const firstMatchFrom = (lines: Lines, order: readonly number[], file: number): number => {
  const places = new Map(order.map((index, place) => [index, place]));
  const start = places.get(file) ?? 0;
  const row = lines.findIndex((line) => (places.get(line.file) ?? 0) >= start);

  return row === -1 ? 0 : matchIn(lines, row);
};

export const groupByFile = (lines: Lines): readonly FoundFile[] => {
  const files = new Map<
    number,
    { file: number; count: number; rows: FoundFile['rows'][number][] }
  >();

  for (const [row, line] of lines.entries()) {
    const known = files.get(line.file) ?? { file: line.file, count: 0, rows: [] };

    known.count += line.count;
    known.rows.push({ row, line });
    files.set(line.file, known);
  }

  return Array.from(files.values());
};

/** The files that show their lines in the list at first. */
export const openAtFirst = (lines: Lines, closed: readonly number[]): readonly number[] =>
  groupByFile(lines)
    .filter(({ file, count }) => count < many && !closed.includes(file))
    .map(({ file }) => file);

/** Says where the reader is among the matches. */
export const describeMatches = (
  { lines, more }: Pick<typeof Found.Type, 'lines' | 'more'>,
  at: number,
  total: number,
): string => {
  const count = countMatches(lines);
  const files = groupByFile(lines).length;
  const matches = plural(count, 'match', 'matches');

  if (count === 0) {
    return 'No matches';
  }

  const among = more ? 'the first ' + matches : matches;

  return `${at + 1} of ${among} in ${files} of ${plural(total, 'file')}`;
};
