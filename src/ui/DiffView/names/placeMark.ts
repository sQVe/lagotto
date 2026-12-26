import type { Side } from '../layout/place.ts';
import type { Block } from '../layout/reviewLayout.ts';
import { panTo } from '../matchMarks.ts';
import { boundary, linesOf } from '../selection/codeRange.ts';
import { numbersOf } from './nameAt.ts';

/** A name that the reader went to: a line of a file, and the characters there that it takes. */
export interface NamePlace {
  readonly index: number;
  readonly side: Side;
  readonly line: number;
  readonly start: number;
  readonly end: number;
}

/** A block on screen. */
interface Drawn {
  readonly element: HTMLElement;
  readonly block: Block;
}

/** Shows the name that the reader went to, wherever its line is drawn. */
export interface PlaceMark {
  readonly set: (next: NamePlace | undefined) => void;
  readonly show: (drawn: Drawn) => void;
  readonly drop: (element: HTMLElement) => void;
}

const highlightName = 'named-place';

export const placeMark = (): PlaceMark => {
  let place: NamePlace | undefined;
  let marked: { readonly element: HTMLElement; readonly range: Range } | undefined;
  /** Whether a long line still has to move until the name is in view. */
  let isNew = false;

  const clear = () => {
    if (marked) {
      CSS.highlights.get(highlightName)?.delete(marked.range);
    }

    marked = undefined;
  };

  const drop = (element: HTMLElement) => {
    if (marked?.element === element) {
      clear();
    }
  };

  return {
    set: (next) => {
      clear();
      place = next;
      isNew = true;
    },
    show: ({ element, block }) => {
      drop(element);

      const root = element.querySelector('diffs-container')?.shadowRoot;

      if (!place || !root || block.index !== place.index) {
        return;
      }

      const { side, line, start, end } = place;
      const row = linesOf(root, side).find((other) => numbersOf(other)[side] === line);
      const from = row && boundary(row, start);
      const to = row && boundary(row, end);

      if (!from || !to) {
        return;
      }

      const range = document.createRange();
      const highlight = CSS.highlights.get(highlightName) ?? new Highlight();

      range.setStart(from.text, from.remaining);
      range.setEnd(to.text, to.remaining);
      // What the reader selects goes on top.
      highlight.priority = -1;
      highlight.add(range);
      CSS.highlights.set(highlightName, highlight);
      marked = { element, range };

      if (isNew) {
        isNew = false;
        panTo(range);
      }
    },
    drop,
  };
};
