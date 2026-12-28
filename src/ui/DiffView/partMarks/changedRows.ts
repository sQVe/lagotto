import type { FileDiffMetadata } from '@pierre/diffs';

import { addLines, holdsLine, linesFrom, noLines } from '../../../core/lineRanges.ts';
import type { Lines } from '../../../core/lineRanges.ts';
import type { Layout, Side } from '../layout/place.ts';
import { wholeLines } from '../selection/codeRange.ts';
import type { CodeRange } from '../selection/codeRange.ts';

/** A line of a page: unchanged with both numbers, or changed with one. */
export interface PatchRow {
  /** The row it is drawn in, counted from the start of the page. */
  readonly row: number;
  readonly old: number | undefined;
  readonly new: number | undefined;
  readonly length: number;
  /** Where its text starts and ends, without the space around it. */
  readonly text: readonly [number, number];
}

interface DrawnPage {
  readonly page: number;
  readonly rows: readonly PatchRow[];
}

export interface Edge {
  readonly line: number;
  readonly offset: number;
}

type Drawn = Pick<FileDiffMetadata, 'hunks' | 'additionLines' | 'deletionLines'>;

const measure = (line = ''): Pick<PatchRow, 'length' | 'text'> => {
  const { length } = line.replace(/\r?\n$/u, '');

  return { length, text: [line.length - line.trimStart().length, line.trimEnd().length] };
};

/**
 * Lists the lines of a page with the row each one is drawn in. The renderer puts similar lines
 * beside each other, so the order can differ from the one Git writes.
 */
export const readRows = (diff: Drawn | null, layout: Layout): readonly PatchRow[] => {
  // A page never holds more than one hunk.
  const hunk = diff?.hunks[0];
  const rows: PatchRow[] = [];

  if (!hunk) {
    return rows;
  }

  let { deletionStart: old, additionStart: next } = hunk;
  let top = 0;

  for (const part of hunk.hunkContent) {
    const isContext = part.type === 'context';
    const [removed, added] = isContext ? [0, part.lines] : [part.deletions, part.additions];
    const below = layout === 'unified' ? removed : 0;

    for (let line = 0; line < removed; line++) {
      const size = measure(diff.deletionLines[part.deletionLineIndex + line]);

      rows.push({ row: top + line, old: old++, new: undefined, ...size });
    }

    for (let line = 0; line < added; line++) {
      const size = measure(diff.additionLines[part.additionLineIndex + line]);
      const both = isContext ? old++ : undefined;

      rows.push({ row: top + below + line, old: both, new: next++, ...size });
    }

    top += Math.max(removed, below + added);
  }

  return rows;
};

export const isChanged = ({ old, new: next }: PatchRow): boolean =>
  old === undefined || next === undefined;

/**
 * The new line that a line became, or the one after it when nothing took its place. Says nothing
 * when the page has only removed lines.
 */
export const newLineAt = (rows: readonly PatchRow[], line: PatchRow): number | undefined => {
  if (line.new !== undefined) {
    return line.new;
  }

  const paired = rows.find((other) => other.row === line.row && other.new !== undefined);

  if (paired) {
    return paired.new;
  }

  const place = rows.indexOf(line);
  const start = rows.slice(0, place).findLastIndex((row) => row.new !== undefined) + 1;
  const rest = rows.slice(place).filter((row) => row.new !== undefined);
  const unchanged = rest.findIndex((row) => row.old !== undefined);
  const beside = unchanged === -1 ? rest : rest.slice(0, unchanged);
  const next = beside[Math.min(place - start, beside.length - 1)] ?? rest[0];
  const above = rows[start - 1]?.new;

  return next?.new ?? (above === undefined ? undefined : above + 1);
};

/**
 * The lowest changed row from one row to another. Side by side, removed lines are listed before the
 * added ones beside them, so the last line in the list can be higher up. The unchanged lines among
 * `commented` count too, by their new numbers.
 */
export const lastChangedRow = (
  rows: readonly PatchRow[],
  from: number,
  to: number,
  commented: Lines['new'] = [],
): number | undefined => {
  const isAsked = (line: PatchRow) => line.new !== undefined && holdsLine(commented, line.new);
  const inside = rows.filter((line) => line.row >= from && line.row < to);
  const found = inside.filter((line) => isChanged(line) || isAsked(line));

  return found.length === 0 ? undefined : Math.max(...found.map(({ row }) => row));
};

/** The changed lines on some rows, and the unchanged ones among `commented`, by their new numbers. */
export const linesBetween = (
  rows: readonly PatchRow[],
  from: number,
  to: number,
  commented: Lines['new'] = [],
): Lines => {
  const inside = rows.filter((line) => line.row >= from && line.row < to);
  const changed = inside.filter(isChanged);

  const others = inside.filter(
    (line) => !isChanged(line) && line.new !== undefined && holdsLine(commented, line.new),
  );

  if (changed.length + others.length === 0) {
    return noLines;
  }

  const own = linesFrom(
    changed.flatMap(({ old }) => old ?? []),
    changed.flatMap(({ new: next }) => next ?? []),
  );

  const asked = others.flatMap(({ new: next }) => next ?? []);

  return asked.length === 0 ? own : addLines(own, linesFrom([], asked));
};

/** The lines of a page that one version has. */
export const linesOn = (rows: readonly PatchRow[], side: Side): readonly PatchRow[] =>
  rows.filter((row) => (side === 'left' ? row.old : row.new) !== undefined);

const startRow = (own: readonly PatchRow[], first: Edge | undefined, isOne: boolean) => {
  // A page between two others is selected as a whole.
  if (!first) {
    return 0;
  }

  const isPast = first.offset > 0 && first.offset === own[first.line]?.length;

  return own[first.line + Number(isPast && !isOne)]?.row;
};

const endRow = (own: readonly PatchRow[], last: Edge | undefined, isOne: boolean) =>
  last ? own[last.line - Number(last.offset === 0 && !isOne)]?.row : Infinity;

/**
 * The rows that a selection in one version touches, as the first and the one after the last. A
 * selection that stops before the first character of a line does not touch it.
 */
export const selectedRows = (
  rows: readonly PatchRow[],
  side: Side,
  first: Edge | undefined,
  last: Edge | undefined,
): readonly [number, number] => {
  const own = linesOn(rows, side);
  // Within one line, any selected character counts.
  const isOne = first?.line === last?.line && first !== undefined;
  const from = startRow(own, first, isOne);
  const to = endRow(own, last, isOne);

  return from === undefined || to === undefined ? [0, 0] : [from, to + 1];
};

export const joinKnown = (parts: readonly (Lines | undefined)[]): Lines | undefined =>
  parts.every((part) => part !== undefined) ? addLines(...parts) : undefined;

/**
 * The lines from one row to another, in each version that has some there. The pages between are not
 * needed. On the first or last page a version can have none, so its range can start after the last
 * line there, or end before the first one.
 */
export const rangesBetween = (
  start: DrawnPage & { readonly from: number },
  end: DrawnPage & { readonly to: number },
): CodeRange[] =>
  (['left', 'right'] as const).flatMap((side) => {
    const count = (rows: readonly PatchRow[], below: number) =>
      linesOn(rows, side).filter(({ row }) => row < below).length;

    const first = { page: start.page, line: count(start.rows, start.from) };
    const last = { page: end.page, line: count(end.rows, end.to) - 1 };
    const isSkipped = first.line === linesOn(start.rows, side).length && last.line === -1;
    // The pages of a file are numbered in order, so nothing is between these two.
    const isBetween = isSkipped && last.page === first.page + 1;
    const isReversed = first.page === last.page && first.line > last.line;

    return isBetween || isReversed ? [] : [wholeLines(side, first, last)];
  });
