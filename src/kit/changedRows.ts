import type { FileDiffMetadata } from '@pierre/diffs';

import { addLines, linesFrom, noLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import type { Layout, Side } from './place.ts';

/** A line of a page: unchanged with both numbers, or changed with one. */
export interface PatchRow {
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

type Drawn = Pick<FileDiffMetadata, 'hunks' | 'additionLines' | 'deletionLines'>;

const lengthOf = (text = '') => text.replace(/\n$/u, '').length;

/**
 * Lists the lines of a page with the row each one is drawn in. Pierre puts lines that look alike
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
      const length = lengthOf(diff.deletionLines[part.deletionLineIndex + line]);

      rows.push({ row: top + line, old: old++, new: undefined, length });
    }

    for (let line = 0; line < added; line++) {
      const length = lengthOf(diff.additionLines[part.additionLineIndex + line]);
      const both = isContext ? old++ : undefined;

      rows.push({ row: top + below + line, old: both, new: next++, length });
    }

    top += Math.max(removed, below + added);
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
