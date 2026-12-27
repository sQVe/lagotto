import { boundary } from './codeRange.ts';
import type { Pointed } from './codeRange.ts';
import { markText } from './painted.ts';

export interface Passage {
  rows: readonly string[];
  line: number;
}

export interface Endpoint extends Passage {
  offset: number;
}

/** Some rows of a document. */
export interface SelectedRows {
  readonly kind: 'prose';
  readonly rows: readonly string[];
  readonly first: number;
  readonly last: number;
  /** Where it starts in the text of its first row, and ends in that of its last one. */
  readonly from: number;
  readonly to: number;
}

export const proseHit = (
  event: Pointed,
  passages: WeakMap<Element, Passage>,
): Endpoint | undefined => {
  const row = event.target instanceof Element ? event.target.closest('.prose') : null;

  if (!row) {
    return undefined;
  }

  const passage = passages.get(row);
  const caret = document.caretPositionFromPoint(event.clientX, event.clientY);

  if (!passage || !caret || !row.contains(caret.offsetNode)) {
    return undefined;
  }

  const range = document.createRange();

  range.selectNodeContents(row);
  range.setEnd(caret.offsetNode, caret.offset);

  return { ...passage, offset: range.toString().length };
};

const proseRange = (a: Endpoint, b: Endpoint) => {
  const sameLine = a.line === b.line && a.offset <= b.offset;
  const forward = a.line < b.line || sameLine;
  const first = forward ? a : b;
  const last = forward ? b : a;

  return { first, last };
};

export const prosePaint = (
  node: HTMLElement,
  passages: WeakMap<Element, Passage>,
  a: Endpoint,
  b: Endpoint,
): void => {
  const { first, last } = proseRange(a, b);
  const ranges: Range[] = [];

  for (const row of node.querySelectorAll<HTMLElement>('.prose')) {
    const passage = passages.get(row);

    if (passage?.rows !== a.rows || passage.line < first.line || passage.line > last.line) {
      continue;
    }

    const range = document.createRange();

    range.selectNodeContents(row);
    const start = boundary(row, first.offset);
    const end = boundary(row, last.offset);

    if (passage.line === first.line && start) {
      range.setStart(start.text, start.remaining);
    }

    if (passage.line === last.line && end) {
      range.setEnd(end.text, end.remaining);
    }

    ranges.push(range);
  }

  markText(node, 'prose', ranges);
};

export const proseCopy = (a: Endpoint, b: Endpoint): string | undefined => {
  if (a.line === b.line && a.offset === b.offset) {
    return undefined;
  }

  const { first, last } = proseRange(a, b);
  const rows = a.rows.slice(first.line, last.line + 1);
  const end = rows.length - 1;

  rows[end] = rows[end]?.slice(0, last.offset) ?? '';
  rows[0] = rows[0]?.slice(first.offset) ?? '';

  return rows.join('\n');
};

/** The rows of a document with selected text, and where it starts and ends in them. */
export const proseSelected = (a: Endpoint, b: Endpoint): SelectedRows => {
  const { first, last } = proseRange(a, b);
  const { rows } = a;
  const isOne = first.line === last.line;
  const isPast = !isOne && first.offset > 0 && first.offset === rows[first.line]?.length;
  const isBefore = !isOne && last.offset === 0;
  const end = last.line - Number(isBefore);

  return {
    kind: 'prose',
    rows,
    first: first.line + Number(isPast),
    last: end,
    from: isPast ? 0 : first.offset,
    to: isBefore ? (rows[end]?.length ?? 0) : last.offset,
  };
};
