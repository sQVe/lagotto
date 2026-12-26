import type { Buffer } from 'node:buffer';

import type { LineRange } from '../../lineRanges.ts';

/** Lines that are the same in two versions of a file: the first of each, and how many. */
type Stretch = readonly [before: number, after: number, lines: number];

export interface LineMap {
  readonly toAfter: (lines: readonly LineRange[]) => LineRange[];
  readonly toBefore: (lines: readonly LineRange[]) => LineRange[];
  /** Where a line is, or else the line above the place where it was. */
  readonly nearest: (before: number) => number;
}

const ranges = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;

const carry = (
  lines: readonly LineRange[],
  stretches: readonly Stretch[],
  [from, to]: readonly [0 | 1, 0 | 1],
) =>
  lines.flatMap(([first, last]) =>
    stretches.flatMap((stretch): LineRange[] => {
      const start = Math.max(first, stretch[from]);
      const end = Math.min(last, stretch[from] + stretch[2] - 1);
      const moved = stretch[to] - stretch[from];

      return start <= end ? [[start + moved, end + moved]] : [];
    }),
  );

/** Tells where the lines of a file went, from the hunks of a diff without any lines around them. */
export const lineMap = (hunks: readonly Buffer[]): LineMap => {
  const stretches: Stretch[] = [];
  let before = 1;
  let after = 1;

  for (const hunk of hunks) {
    const text = hunk.toString('latin1', 0, hunk.indexOf('\n'));
    const [, old, removed = '1', next, added = '1'] = ranges.exec(text) ?? [];
    // An empty Git range names the line before the insertion point.
    const start = Number(old) + Number(removed === '0');

    stretches.push([before, after, start - before]);
    before = start + Number(removed);
    after = Number(next) + Number(added === '0') + Number(added);
  }

  stretches.push([before, after, Infinity]);

  return {
    toAfter: (lines) => carry(lines, stretches, [0, 1]),
    toBefore: (lines) => carry(lines, stretches, [1, 0]),
    nearest: (line) => {
      const [first, moved, lines] = stretches.findLast(([start]) => start <= line) ?? [1, 1, 0];

      return Math.max(1, Math.min(moved + line - first, moved + lines - 1));
    },
  };
};
