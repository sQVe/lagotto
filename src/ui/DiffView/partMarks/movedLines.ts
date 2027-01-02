import { setTip } from '../../../kit/overlays/Tooltip.ts';
import type { PagedFile, Side } from '../layout/place.ts';

type Moves = NonNullable<PagedFile['moves']>;

/** The move that a line of one version is part of, as its place in the list, and its number in the other version. */
const moveWith = (moves: Moves, side: Side, line: number) => {
  for (const [place, [old, next, lines]] of moves.entries()) {
    const [first, other] = side === 'left' ? [old, next] : [next, old];

    if (line >= first && line < first + lines) {
      return { place, other: other + line - first };
    }
  }

  return undefined;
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
      delete element.dataset.tip;
      delete element.dataset.tipAt;
    } else {
      const way = side === 'left' ? 'to' : 'from';

      element.dataset.move = String(move.place);
      element.dataset.tipAt = 'pointer';
      setTip(element, `Moved ${way} line ${move.other}, unchanged`);
    }

    element.toggleAttribute('data-other-move', move !== undefined && move.place % 2 === 1);
  }
};
