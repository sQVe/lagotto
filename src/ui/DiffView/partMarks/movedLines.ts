import type { PagedFile, Side } from '../layout/place.ts';

type Moves = NonNullable<PagedFile['moves']>;

/** The move that a line of one version is part of, as its place in the list. */
const moveWith = (moves: Moves, side: Side, line: number) => {
  const place = moves.findIndex(([old, next, lines]) => {
    const first = side === 'left' ? old : next;

    return line >= first && line < first + lines;
  });

  return place === -1 ? undefined : place;
};

/** Gives the lines of a drawn page that moved the number of their move, and every other one a color of its own. */
export const markMoves = (root: ShadowRoot, moves: Moves = []): void => {
  const lines = moves.length === 0 ? '[data-move]' : '[data-line-type^="change-"], [data-move]';

  for (const element of root.querySelectorAll<HTMLElement>(lines)) {
    const { lineType, columnNumber, line } = element.dataset;
    const side = lineType === 'change-deletion' ? 'left' : 'right';
    const isChanged = lineType?.startsWith('change-') === true;
    const move = isChanged ? moveWith(moves, side, Number(columnNumber ?? line)) : undefined;

    if (move === undefined) {
      delete element.dataset.move;
    } else {
      element.dataset.move = String(move);
    }

    element.toggleAttribute('data-other-move', move !== undefined && move % 2 === 1);
  }
};
