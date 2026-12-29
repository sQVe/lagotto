import type { Side } from '../layout/place.ts';
import { isBefore, linesOf, wholeLines } from './codeRange.ts';
import type { CodeRange, Line } from './codeRange.ts';
import { pickLines } from './picks.ts';
import type { Pick, PickedCode } from './picks.ts';
import { isOneColumn, lineOf, pickRows, rootOf, rowsAt, rowsOf } from './rowRanges.ts';
import type { LineOf, RowRange } from './rowRanges.ts';

interface Context {
  readonly node: HTMLElement;
  readonly pages: () => readonly number[];
  readonly selected: () => {
    readonly picks: readonly Pick[];
    /** The row where the reader started. */
    readonly anchor: RowRange | undefined;
    readonly isDragging: boolean;
  };
  readonly show: (picks: readonly Pick[], anchor: RowRange) => void;
}

/** Selects lines without the mouse. */
export interface Stretching {
  /** Selects from one line to another line of the same version, also when they are not drawn yet. */
  readonly selectLines: (first: LineOf, last: LineOf) => void;
  /** Selects one line, unless the reader is dragging. */
  readonly selectLine: (line: LineOf) => LineOf | undefined;
  /** Moves the end of the last selected lines one line up or down, and says where it is then. */
  readonly stretch: (direction: number) => LineOf | undefined;
  /** Selects only the line above or below that end, and says where it is. */
  readonly step: (direction: number) => LineOf | undefined;
  /** Selects only the line of the other version beside that end, if it has one there. */
  readonly cross: (side: Side) => LineOf | undefined;
  /**
   * Moves that end to the last line that is all between two heights of the window, or the first one
   * when it goes up. It never comes back from beyond them.
   */
  readonly stretchTo: (direction: number, top: number, bottom: number) => void;
}

/** Selected lines that the keyboard makes longer or shorter. */
interface Stretch {
  /** The row where they start. */
  readonly anchor: RowRange;
  /** The line at the other end, which moves. */
  readonly end: LineOf;
  /** The same pick with other lines there instead. */
  readonly put: (lines: PickedCode) => PickedCode;
}

const isSame = (a: Line, b: Line) => a.page === b.page && a.line === b.line;

const isSameRange = (a: CodeRange) => (b: CodeRange) =>
  a.side === b.side && isSame(a.first, b.first) && isSame(a.last, b.last);

const isEmpty = ({ first, last }: CodeRange) => first.page === last.page && first.line > last.line;

/** The drawn line of a version at a place. */
export const elementAt = (
  node: HTMLElement,
  side: Side,
  { page, line }: Line,
): HTMLElement | undefined => {
  const root = rootOf(node, page);

  return root && linesOf(root, side)[line];
};

/** How the last pick goes on side by side. A change that was picked whole goes on from its end. */
const stretchLines = (
  ranges: readonly CodeRange[],
  start: CodeRange | undefined,
): Stretch | undefined => {
  const startsAt = ranges.findLastIndex(({ side, first, last }) => {
    if (side !== start?.side) {
      return false;
    }

    return isSame(first, start.first) || isSame(last, start.last);
  });

  const lastNew = ranges.findLastIndex(({ side }) => side === 'right');
  const place = [startsAt, lastNew, ranges.length - 1].find((at) => at !== -1) ?? -1;
  const range = ranges[place];

  if (!range) {
    return undefined;
  }

  const { side, first, last } = range;

  const put = (lines: PickedCode): PickedCode => ({
    kind: 'code',
    ranges: [...ranges.toSpliced(place, 1), ...lines.ranges],
  });

  if (!start || startsAt === -1) {
    return { anchor: [wholeLines(side, first, first)], end: { side, ...last }, put };
  }

  const end = isSame(last, start.last) ? first : last;

  return { anchor: [start], end: { side, ...end }, put };
};

/** The first or last line of some rows in one column, whichever version it is of. */
const edgeOf = (
  node: HTMLElement,
  ranges: readonly CodeRange[],
  edge: 'first' | 'last',
): LineOf | undefined => {
  const lines = ranges.map((range) => ({
    side: range.side,
    page: range[edge].page,
    line: range[edge].line,
  }));

  const drawn = lines.flatMap((line) => {
    const top = elementAt(node, line.side, line)?.getBoundingClientRect().top;

    return top === undefined ? [] : { line, top };
  });

  const sorted = drawn.toSorted((a, b) => a.top - b.top);
  const found = edge === 'first' ? sorted[0] : sorted.at(-1);

  return found?.line ?? lines.at(-1);
};

/** The next line, up or down. Nothing at the end, or where nothing is drawn yet. */
const lineAfter = (
  node: HTMLElement,
  from: LineOf,
  direction: number,
  pages: readonly number[],
): LineOf | undefined => {
  const { side, page } = from;
  const root = rootOf(node, page);

  if (!root) {
    return undefined;
  }

  const rows = rowsOf(root, side);
  const element = linesOf(root, side)[from.line];
  const row = rows[(element ? rows.indexOf(element) : from.line) + direction];

  if (row) {
    return lineOf(root, row);
  }

  const following = pages.slice(pages.indexOf(page) + 1);
  const others = direction > 0 ? following : pages.slice(0, pages.indexOf(page)).toReversed();

  // A page can have no lines of this version.
  for (const other of others) {
    const next = rootOf(node, other);

    if (!next) {
      return undefined;
    }

    const rowsThere = rowsOf(next, side);
    const found = direction > 0 ? rowsThere[0] : rowsThere.at(-1);

    if (found) {
      return lineOf(next, found);
    }
  }

  return undefined;
};

const holds = (ranges: readonly CodeRange[], row: RowRange, pages: readonly number[]) =>
  row.some(({ side, first, last }) =>
    ranges.some((range) => {
      const isAfterFirst = range.side === side && !isBefore(first, range.first, pages);

      return isAfterFirst && !isBefore(last, first, pages) && !isBefore(range.last, last, pages);
    }),
  );

const rowOf = (node: HTMLElement, line: LineOf, pages: readonly number[]): RowRange =>
  rowsAt(node, wholeLines(line.side, line, line), pages);

/** The first row of the selected ones without a gap above the last one. */
const topOf = (
  node: HTMLElement,
  ranges: readonly CodeRange[],
  end: LineOf,
  pages: readonly number[],
): RowRange => {
  let top = end;
  let above = lineAfter(node, top, -1, pages);

  while (above && holds(ranges, rowOf(node, above, pages), pages)) {
    top = above;
    above = lineAfter(node, top, -1, pages);
  }

  return rowOf(node, top, pages);
};

/** What some ranges have above a row. */
const aboveOf = (ranges: readonly CodeRange[], row: RowRange, pages: readonly number[]) =>
  ranges.flatMap((range) => {
    const start = row.find(({ side }) => side === range.side)?.first;

    if (!start || isBefore(range.last, start, pages)) {
      return range;
    }

    const last = { page: start.page, line: start.line - 1 };

    return isBefore(last, range.first, pages) ? [] : wholeLines(range.side, range.first, last);
  });

/** Which end of some ranges moves, when they go from one row to another without a gap. */
const movingEnd = (
  node: HTMLElement,
  ranges: readonly CodeRange[],
  anchor: RowRange,
  pages: readonly number[],
): LineOf | undefined => {
  const endsAt = (edge: 'first' | 'last') =>
    ranges.every((range) => {
      const start = anchor.find(({ side }) => side === range.side);

      return start !== undefined && isSame(range[edge], start[edge]);
    });

  const isWhole = (end: LineOf) => {
    // Off screen, what is between is not known.
    if (!elementAt(node, end.side, end)) {
      return true;
    }

    const { ranges: all } = pickRows(anchor, rowOf(node, end, pages), pages);

    return all.length === ranges.length && all.every((range) => ranges.some(isSameRange(range)));
  };

  // The row itself can have been taken out since.
  if (!holds(ranges, anchor, pages)) {
    return undefined;
  }

  for (const [from, to] of [
    ['first', 'last'],
    ['last', 'first'],
  ] as const) {
    const end = endsAt(from) ? edgeOf(node, ranges, to) : undefined;

    if (end && isWhole(end)) {
      return end;
    }
  }

  return undefined;
};

const goOn = (anchor: RowRange, end: LineOf, kept: readonly CodeRange[]): Stretch => ({
  anchor,
  end,
  put: (lines) => ({ kind: 'code', ranges: [...kept, ...lines.ranges] }),
});

/**
 * How the last pick goes on in one column, with both versions. A row that was taken out of it stays
 * out, so only what is below that goes on. The rest stays in the same pick, because a copy takes one
 * version of each.
 */
const stretchRows = (
  node: HTMLElement,
  ranges: readonly CodeRange[],
  anchor: RowRange | undefined,
  pages: readonly number[],
): Stretch | undefined => {
  // The lines that moved last are at the end, in one version or in both.
  for (const count of anchor ? [2, 1] : []) {
    const moved = ranges.slice(-count);
    const end = anchor && movingEnd(node, moved, anchor, pages);

    if (end) {
      return goOn(anchor, end, ranges.slice(0, -count));
    }
  }

  const end = edgeOf(node, ranges, 'last');
  const top = end && topOf(node, ranges, end, pages);

  return top && goOn(top, end, aboveOf(ranges, top, pages));
};

/** The first line that starts between two heights of the window, in the new version if it is there. */
export const firstBetween = (
  node: HTMLElement,
  top: number,
  bottom: number,
): LineOf | undefined => {
  for (const host of node.querySelectorAll('diffs-container')) {
    const root = host.shadowRoot;

    if (!root || host.getBoundingClientRect().bottom <= top) {
      continue;
    }

    for (const side of ['right', 'left'] as const) {
      const row = rowsOf(root, side).find((other) => other.getBoundingClientRect().top >= top);

      if (row && row.getBoundingClientRect().top < bottom) {
        return lineOf(root, row);
      }
    }
  }

  return undefined;
};

/**
 * The line of the other version beside a line. Beside the end of a longer version there is none, so
 * that is the last changed line above it.
 */
const lineBesideIn = (node: HTMLElement, from: LineOf, side: Side): Line | undefined => {
  const top = elementAt(node, from.side, from)?.getBoundingClientRect().top;
  const root = rootOf(node, from.page);

  if (!root || top === undefined) {
    return undefined;
  }

  const lines = linesOf(root, side);
  const line = lines.findLastIndex((other) => other.getBoundingClientRect().top <= top);
  const found = lines[line];
  const isLevel = found?.getBoundingClientRect().top === top;
  const isChange = found?.dataset.lineType?.startsWith('change-') === true;

  return isLevel || isChange ? { page: from.page, line } : undefined;
};

/** The first or last line that is all between two heights of the window. */
const lineAtEdge = (
  node: HTMLElement,
  side: Side,
  direction: number,
  [top, bottom]: readonly [number, number],
  pages: readonly number[],
): LineOf | undefined => {
  const isInside = (row: HTMLElement) => {
    const place = row.getBoundingClientRect();

    return place.top >= top && place.bottom <= bottom;
  };

  for (const page of direction > 0 ? pages.toReversed() : pages) {
    const root = rootOf(node, page);
    const rows = root ? rowsOf(root, side) : [];
    const row = direction > 0 ? rows.findLast(isInside) : rows.find(isInside);

    if (root && row) {
      return lineOf(root, row);
    }
  }

  return undefined;
};

export const stretching = ({ node, pages, selected, show }: Context): Stretching => {
  const now = () => {
    const { picks, anchor, isDragging } = selected();
    const pick = picks.at(-1);

    if (isDragging || pick?.kind !== 'code') {
      return undefined;
    }

    // Another layout can have drawn the row where the reader started.
    const line = anchor?.findLast((range) => !isEmpty(range));

    const from = isOneColumn(node)
      ? stretchRows(node, pick.ranges, line && rowsAt(node, line, pages(), anchor), pages())
      : stretchLines(pick.ranges, line);

    return from && { ...from, picks };
  };

  const selectOne = (line: LineOf): LineOf => {
    const row = rowOf(node, line, pages());

    show([pickRows(row, row, pages())], row);

    return line;
  };

  /** Selects from the row where the selection started to another one. */
  const selectTo = ({ picks, anchor, put }: Stretch & { picks: readonly Pick[] }, next: LineOf) => {
    const row = rowOf(node, next, pages());

    show([...picks.slice(0, -1), put(pickRows(anchor, row, pages()))], anchor);
  };

  /** Whether a line is above another one, when both can be drawn. */
  const isAbove = (a: LineOf, b: LineOf) => {
    if (a.page !== b.page) {
      return isBefore(a, b, pages());
    }

    const [top, other] = [a, b].map((line) =>
      elementAt(node, line.side, line)?.getBoundingClientRect(),
    );

    return top !== undefined && other !== undefined && top.top < other.top;
  };

  return {
    selectLines(first, last) {
      const start = wholeLines(first.side, first, first);
      const end = wholeLines(first.side, last, last);

      show([pickLines(start, end, pages())], [start]);
    },
    selectLine: (line) => (selected().isDragging ? undefined : selectOne(line)),
    stretch(direction) {
      const from = now();
      const next = from && lineAfter(node, from.end, direction, pages());

      if (next) {
        selectTo(from, next);
      }

      return next ?? from?.end;
    },
    step(direction) {
      const from = now();

      if (!from) {
        return undefined;
      }

      const { end } = from;
      const next = lineAfter(node, end, direction, pages());

      // Off screen, the lines around it are not drawn. The next press goes on once they are.
      return next || elementAt(node, end.side, end) ? selectOne(next ?? end) : end;
    },
    cross(side) {
      const from = now();

      if (!from || from.end.side === side) {
        return undefined;
      }

      const line = lineBesideIn(node, from.end, side);

      return line && selectOne({ side, ...line });
    },
    stretchTo(direction, top, bottom) {
      const from = now();
      const line = from && lineAtEdge(node, from.end.side, direction, [top, bottom], pages());

      if (!from || !line) {
        return;
      }

      if (direction > 0 ? isAbove(from.end, line) : isAbove(line, from.end)) {
        selectTo(from, line);
      }
    },
  };
};
