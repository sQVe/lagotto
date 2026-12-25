import { stretchOn } from './lines.ts';
import type { Comment, Covered, Numbered, Stretch } from './lines.ts';

/** How the line that joins a comment to its code looks beside one row. */
type Tie = 'solid' | 'dotted' | 'faint' | 'faintDotted';

interface Joined extends Stretch {
  readonly isFaint: boolean;
}

/** The joining line beside a line, and past what is drawn between it and the next one. */
export interface Ties {
  readonly beside: Tie | undefined;
  readonly below: Tie | undefined;
}

/** Whether a joining line goes on below a line. */
const passesBelow = ({ from, to, goesOn }: Joined, place: number) =>
  from <= place && place < (goesOn ? to + 1 : to);

/** Which of two joining lines to draw where they meet. */
const strength = { faintDotted: 0, faint: 1, dotted: 2, solid: 3 } as const;

const tieOf = (isSolid: boolean, isFaint: boolean): Tie => {
  if (isFaint) {
    return isSolid ? 'faint' : 'faintDotted';
  }

  return isSolid ? 'solid' : 'dotted';
};

const strongest = (ties: readonly Tie[]) =>
  ties.toSorted((a, b) => strength[b] - strength[a]).at(0);

/** Finds the joining lines in a column. Those of other comments are faint while one is lit up. */
export const tiesOn = (
  column: readonly Numbered[],
  comments: readonly (Pick<Comment, 'id'> & Pick<Covered, 'lines'>)[],
  lit: string | undefined,
): readonly Ties[] => {
  const joined = comments.flatMap((comment): Joined[] => {
    const stretch = stretchOn(column, comment);

    return stretch ? [{ ...stretch, isFaint: lit !== undefined && lit !== comment.id }] : [];
  });

  return column.map((_, place) => {
    const beside = joined
      .filter(({ from, to }) => from <= place && place <= to)
      .map(({ solid, isFaint }) => tieOf(solid.has(place), isFaint));

    const below = joined
      .filter((line) => passesBelow(line, place))
      .map(({ solid, isFaint }) => tieOf(solid.has(place) && solid.has(place + 1), isFaint));

    return { beside: strongest(beside), below: strongest(below) };
  });
};
