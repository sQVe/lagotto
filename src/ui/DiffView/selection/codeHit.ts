import type { Side } from '../layout/place.ts';
import { linesOf, pageOf, sideOf } from './codeRange.ts';
import type { Point, Pointed } from './codeRange.ts';

interface Hit {
  readonly side: Side;
  readonly point: Point;
  /** The text of the line. */
  readonly text: string;
}

interface Start {
  readonly x: number;
  readonly y: number;
  readonly column: { readonly left: number; readonly right: number } | undefined;
}

/** The character under the pointer. A selection skips the lines that its version does not have. */
export const hit = (event: Pointed, selecting?: Side): Hit | undefined => {
  const row = event
    .composedPath()
    .find((item) => item instanceof HTMLElement && item.hasAttribute('data-line'));

  if (!(row instanceof HTMLElement)) {
    return undefined;
  }

  const root = row.getRootNode();

  if (!(root instanceof ShadowRoot)) {
    return undefined;
  }

  const page = pageOf(root.host);
  const side = selecting ?? sideOf(row);
  const line = linesOf(root, side).indexOf(row);

  if (line === -1) {
    return undefined;
  }

  const caret = document.caretPositionFromPoint(event.clientX, event.clientY, {
    shadowRoots: [root],
  });

  if (!caret || !row.contains(caret.offsetNode)) {
    return undefined;
  }

  const range = document.createRange();

  range.selectNodeContents(row);
  range.setEnd(caret.offsetNode, caret.offset);

  const point = { page, line, offset: range.toString().length };

  return { side, point, text: row.textContent };
};

/** Whether the pointer is over the character before the caret, which goes to the nearest gap. */
export const isBeforeCaret = (event: Pointed): boolean => {
  const [target] = event.composedPath();
  const root = target instanceof Node ? target.getRootNode() : undefined;

  const shadowRoots = root instanceof ShadowRoot ? [root] : [];
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY, { shadowRoots });
  const box = caret?.getClientRect();

  return box ? event.clientX < box.left || event.clientY < box.top : false;
};

/** One version of the code, or the text of a document. */
const columns = '[data-content], [data-diff], .prose';

/**
 * The part of a column that shows. Without wrapping, the text is as wide as its longest line, and pans
 * under the line numbers.
 */
const shownPart = (column: Element): Start['column'] => {
  const { left, right } = column.getBoundingClientRect();
  const pane = column.parentElement?.closest('[data-code]');
  const box = pane?.getBoundingClientRect();

  if (!pane || !box || box.width === 0) {
    return { left, right };
  }

  const numbers = pane.querySelector('[data-gutter]')?.getBoundingClientRect();

  return { left: Math.max(left, numbers?.right ?? box.left), right: Math.min(right, box.right) };
};

/** Where the button goes down, and the column that is there. */
export const startAt = (event: Pointed): Start => {
  const [inner] = event.composedPath();
  const column = inner instanceof Element ? inner.closest(columns) : null;

  return { x: event.clientX, y: event.clientY, column: column ? shownPart(column) : undefined };
};
