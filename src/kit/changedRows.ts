import { addLines, linesFrom, noLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import type { Layout, Side } from './place.ts';

/** A line of a page as Git writes it: unchanged with both numbers, or changed with one. */
interface PatchRow {
  /** The row it is drawn in, counted from the start of the page. */
  readonly row: number;
  readonly old: number | undefined;
  readonly new: number | undefined;
  readonly length: number;
}

interface Edge {
  readonly line: number;
  readonly offset: number;
}

const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u;

/** Reads the lines of a page, and the row each one is drawn in. */
export const readRows = (text: string, layout: Layout): readonly PatchRow[] => {
  // Search by LF only: a multiline regex also starts lines after U+2028 and U+2029.
  const start = text.startsWith('@@ ') ? 0 : text.indexOf('\n@@ ') + 1;
  const [header = '', ...lines] = text.slice(start).split('\n');
  const numbers = hunk.exec(header);
  const rows: PatchRow[] = [];
  let old = Number(numbers?.[1]);
  let next = Number(numbers?.[2]);
  let removed = 0;
  let added = 0;

  for (const line of numbers ? lines : []) {
    const marker = line[0];
    const length = line.length - 1;

    // In two columns each version goes on by itself until an unchanged line joins them.
    if (layout === 'unified' || marker === ' ') {
      removed = Math.max(removed, added);
      added = removed;
    }

    if (marker === ' ') {
      rows.push({ row: removed++, old: old++, new: next++, length });
      added++;
    } else if (marker === '-') {
      rows.push({ row: removed++, old: old++, new: undefined, length });
    } else if (marker === '+') {
      rows.push({ row: added++, old: undefined, new: next++, length });
    }
  }

  return rows;
};

export const isChanged = ({ old, new: next }: PatchRow): boolean =>
  old === undefined || next === undefined;

/** The changed lines drawn in some rows of a page, in both versions. */
export const linesBetween = (rows: readonly PatchRow[], from: number, to: number): Lines => {
  const changed = rows.filter((line) => isChanged(line) && line.row >= from && line.row < to);

  return changed.length === 0
    ? noLines
    : linesFrom(
        changed.flatMap(({ old }) => old ?? []),
        changed.flatMap(({ new: next }) => next ?? []),
      );
};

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
  const own = rows.filter((row) => (side === 'left' ? row.old : row.new) !== undefined);
  const start = first ?? { line: 0, offset: 0 };
  const end = last ?? { line: own.length - 1, offset: Infinity };
  // Within one line, any selected character counts.
  const isOne = first?.line === last?.line && first !== undefined;
  const isPast = start.offset > 0 && start.offset === own[start.line]?.length;
  const from = own[start.line + Number(isPast && !isOne)];
  const to = own[end.line - Number(end.offset === 0 && !isOne)];

  return from && to ? [from.row, to.row + 1] : [0, 0];
};

/** Puts together the lines of some parts, or says nothing when one of them is not known. */
export const joinKnown = (parts: readonly (Lines | undefined)[]): Lines | undefined =>
  parts.every((part) => part !== undefined) ? addLines(...parts) : undefined;
