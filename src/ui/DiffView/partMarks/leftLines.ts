import type { Side } from '../layout/place.ts';

/** A changed line, where it is drawn, and whether the reader viewed it. */
export interface ChangedLine {
  readonly side: Side;
  readonly page: number;
  /** Its place among the lines of its version on the page. */
  readonly line: number;
  /** Where its page starts in the review. */
  readonly top: number;
  readonly row: number;
  readonly isViewed: boolean;
}

/** The line to start at in a change: the first one left, in the new version if it has one. */
export const firstLeft = (lines: readonly ChangedLine[]): ChangedLine | undefined => {
  const left = lines.filter(({ isViewed }) => !isViewed);
  const among = left.length > 0 ? left : lines;

  return among.find(({ side }) => side === 'right') ?? among[0];
};

/**
 * The line to go on to in a change after some of it was marked. Lines above that are not viewed were
 * skipped on purpose, but the other version was not when nothing in it is viewed.
 */
export const nextLeft = (
  lines: readonly ChangedLine[],
  after: Pick<ChangedLine, 'side' | 'top' | 'row'>,
): ChangedLine | undefined => {
  const isBelow = ({ top, row }: ChangedLine) =>
    top === after.top ? row > after.row : top > after.top;

  const next = lines.find((line) => line.side === after.side && !line.isViewed && isBelow(line));

  const others = lines.filter(({ side }) => side !== after.side);

  return next ?? (others.some(({ isViewed }) => isViewed) ? undefined : others[0]);
};
