import { lineHeightOf } from '../../../kit/style/rowHeights.ts';
import type { Side } from '../layout/place.ts';
import { boundary, inOrder, linesOf, pageOf } from './codeRange.ts';
import type { Point } from './codeRange.ts';

export const codePaint = (
  node: HTMLElement,
  { anchor, focus, side }: { anchor: Point; focus: Point; side: Side },
  pages: readonly number[],
): void => {
  const highlight = new Highlight();
  const [first, last] = inOrder(anchor, focus, pages);
  const start = pages.indexOf(first.page);
  const end = pages.indexOf(last.page);

  for (const host of node.querySelectorAll('diffs-container')) {
    const root = host.shadowRoot;
    const page = pageOf(host);
    const place = pages.indexOf(page);

    if (!root || place < start || place > end) {
      continue;
    }

    linesOf(root, side).forEach((row, line) => {
      if (page === first.page && line < first.line) {
        return;
      }

      if (page === last.page && line > last.line) {
        return;
      }

      const range = document.createRange();

      range.selectNodeContents(row);
      const from = boundary(row, first.offset);
      const to = boundary(row, last.offset);

      if (from && page === first.page && line === first.line) {
        range.setStart(from.text, from.remaining);
      }

      if (to && page === last.page && line === last.line) {
        range.setEnd(to.text, to.remaining);
      }

      highlight.add(range);
    });
  }

  CSS.highlights.set('review', highlight);
};

/** Where the first selected line of a rendered row is, or its first line when all of it is selected. */
export const firstLineIn = (row: HTMLElement): { top: number; height: number } | undefined => {
  const text = row.querySelector('.prose');

  if (!text) {
    return undefined;
  }

  const all = document.createRange();

  all.selectNodeContents(text);

  const painted = Array.from(CSS.highlights.get('prose') ?? []).find(
    (range) => range instanceof Range && text.contains(range.startContainer),
  );

  const range = painted instanceof Range ? painted : all;
  const line = Array.from(range.getClientRects()).find(({ width }) => width > 0);
  const height = lineHeightOf(text);
  const middle = line && line.top + line.height / 2 - row.getBoundingClientRect().top;

  return middle === undefined ? undefined : { top: middle - height / 2, height };
};

/** The selected text, when it is within one line on screen, or nothing. */
export const selectedLine = (): string => {
  const [range, ...others] = ['review', 'prose'].flatMap((name) =>
    Array.from(CSS.highlights.get(name) ?? []),
  );

  const text = range instanceof Range && others.length === 0 ? range.toString() : '';
  const line = text.replace(/\n$/u, '');

  return line.includes('\n') ? '' : line;
};
