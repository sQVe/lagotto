import type { Side } from '../layout/place.ts';
import { isBefore, linesOf, pageOf, sideOf, spanOf, wholeLines } from './codeRange.ts';
import type { CodeRange, Line, Pointed } from './codeRange.ts';
import type { PickedCode } from './picks.ts';

/** A line of one version. */
export type LineOf = Line & { readonly side: Side };

/**
 * One or more rows of the screen. Side by side, they are lines of one version. In one column, they
 * have both versions, so that a selection takes everything that it passes. A version without a line
 * in a row has an empty range at that place there.
 */
export type RowRange = readonly CodeRange[];

const columnOf = (root: ShadowRoot): readonly HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>('[data-unified] [data-line]'));

/** What J and K go through on a page: all of one column, or one version side by side. */
export const rowsOf = (root: ShadowRoot, side: Side): readonly HTMLElement[] => {
  const column = columnOf(root);

  return column.length > 0 ? column : linesOf(root, side);
};

export const isOneColumn = (node: HTMLElement): boolean =>
  Array.from(node.querySelectorAll('diffs-container')).some(
    ({ shadowRoot }) => shadowRoot !== null && columnOf(shadowRoot).length > 0,
  );

export const rootOf = (node: HTMLElement, page: number): ShadowRoot | undefined =>
  Array.from(node.querySelectorAll('diffs-container')).find((host) => pageOf(host) === page)
    ?.shadowRoot ?? undefined;

export const lineOf = (root: ShadowRoot, row: HTMLElement): LineOf => {
  const side = sideOf(row);

  return { side, page: pageOf(root.host), line: linesOf(root, side).indexOf(row) };
};

const isIn = (side: Side, { dataset }: HTMLElement) => {
  const other = side === 'left' ? 'change-addition' : 'change-deletion';

  return dataset.lineType !== other;
};

const rangeOf = (root: ShadowRoot, row: HTMLElement): RowRange => {
  const column = columnOf(root);
  const place = column.indexOf(row);

  if (place === -1) {
    const line = lineOf(root, row);

    return [wholeLines(line.side, line, line)];
  }

  const page = pageOf(root.host);

  return (['left', 'right'] as const).map((side) => {
    const line = column.slice(0, place).filter((other) => isIn(side, other)).length;

    const last = isIn(side, row) ? line : line - 1;

    return wholeLines(side, { page, line }, { page, line: last });
  });
};

/** The row of a line, or nothing while its page is not drawn. */
const rowAt = (node: HTMLElement, { side, page, line }: LineOf): RowRange | undefined => {
  const root = rootOf(node, page);
  const row = root && linesOf(root, side)[line];

  return row && rangeOf(root, row);
};

/** The rows that cover two ranges of rows and what is between them. */
const spanRows = (a: RowRange, b: RowRange, pages: readonly number[]): RowRange =>
  a.flatMap((range) => {
    const other = b.find(({ side }) => side === range.side);

    return other ? spanOf(range, other, pages) : [];
  });

/** The rows of some lines of one version. They stay as they were known while they are not drawn. */
export const rowsAt = (
  node: HTMLElement,
  lines: CodeRange,
  pages: readonly number[],
  known: RowRange = [lines],
): RowRange => {
  const { side, first, last } = lines;
  const start = rowAt(node, { side, page: first.page, line: first.line });
  const end = rowAt(node, { side, page: last.page, line: last.line });

  return start && end ? spanRows(start, end, pages) : known;
};

/**
 * The row that is level with the pointer, or the last one above it, for a selection that started at
 * another row.
 */
export const rowBeside = (event: Pointed, start: RowRange | undefined): RowRange | undefined => {
  const side = start?.[0]?.side;
  const root = event.composedPath().find((item) => item instanceof ShadowRoot);

  if (side === undefined || root?.host.matches('diffs-container') !== true) {
    return undefined;
  }

  const rows = rowsOf(root, side);
  const above = rows.findLastIndex((row) => row.getBoundingClientRect().top <= event.clientY);
  const row = rows[Math.max(0, above)];

  return row && rangeOf(root, row);
};

/** Picks the rows from one place to another, without a version that has no line there. */
export const pickRows = (from: RowRange, to: RowRange, pages: readonly number[]): PickedCode => ({
  kind: 'code',
  ranges: spanRows(from, to, pages).filter(({ first, last }) => !isBefore(last, first, pages)),
});

export const isSameRow = (a: RowRange, b: RowRange): boolean =>
  a.every((range, at) => {
    const other = b[at];
    const isSamePage = range.first.page === other?.first.page;
    const isSameLine = range.first.line === other?.first.line;

    return isSamePage && isSameLine && range.last.line === other.last.line;
  });
