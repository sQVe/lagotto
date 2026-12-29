import type { Side } from '../layout/place.ts';
import { isBefore, linesOf, pageOf, spanOf, wholeLines } from './codeRange.ts';
import type { CodeRange, Line } from './codeRange.ts';
import { pickLines } from './picks.ts';
import type { Pick } from './picks.ts';

/** A line of one version. */
export type LineOf = Line & { readonly side: Side };

interface Context {
  readonly node: HTMLElement;
  readonly pages: () => readonly number[];
  readonly selected: () => {
    readonly picks: readonly Pick[];
    /** The line where the reader started. */
    readonly anchor: CodeRange | undefined;
    readonly isDragging: boolean;
  };
  readonly show: (picks: readonly Pick[], anchor: CodeRange) => void;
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
  /** The line where they start. */
  readonly anchor: CodeRange;
  /** The line at the other end, which moves. */
  readonly end: Line;
  /** The same pick with other lines there instead. */
  readonly put: (lines: CodeRange) => Pick;
}

const isSame = (a: Line, b: Line) => a.page === b.page && a.line === b.line;

/** How the last pick goes on, as after a drag. A change that was picked whole goes on from its end. */
const stretchOf = (picks: readonly Pick[], anchor: CodeRange | undefined): Stretch | undefined => {
  const pick = picks.at(-1);
  const ranges = pick?.kind === 'code' ? pick.ranges : [];

  const startsAt = ranges.findLastIndex(({ side, first, last }) => {
    if (side !== anchor?.side) {
      return false;
    }

    return isSame(first, anchor.first) || isSame(last, anchor.last);
  });

  const lastNew = ranges.findLastIndex(({ side }) => side === 'right');
  const place = [startsAt, lastNew, ranges.length - 1].find((at) => at !== -1) ?? -1;
  const range = ranges[place];

  if (!range) {
    return undefined;
  }

  const { side, first, last } = range;

  const put = (lines: CodeRange): Pick => ({ kind: 'code', ranges: ranges.with(place, lines) });

  if (!anchor || startsAt === -1) {
    return { anchor: wholeLines(side, first, first), end: last, put };
  }

  return { anchor, end: isSame(last, anchor.last) ? first : last, put };
};

const hostOf = (node: HTMLElement, page: number) =>
  Array.from(node.querySelectorAll('diffs-container')).find((host) => pageOf(host) === page);

const drawnLines = (node: HTMLElement, page: number, side: Side) => {
  const root = hostOf(node, page)?.shadowRoot;

  return root ? linesOf(root, side) : undefined;
};

/** The drawn line of a version at a place. */
export const elementAt = (
  node: HTMLElement,
  side: Side,
  { page, line }: Line,
): HTMLElement | undefined => drawnLines(node, page, side)?.[line];

/** The next line of a version, up or down. Nothing at the end, or where nothing is drawn yet. */
const lineAfter = (
  node: HTMLElement,
  side: Side,
  { page, line }: Line,
  direction: number,
  pages: readonly number[],
): Line | undefined => {
  if (!drawnLines(node, page, side)) {
    return undefined;
  }

  if (elementAt(node, side, { page, line: line + direction })) {
    return { page, line: line + direction };
  }

  const following = pages.slice(pages.indexOf(page) + 1);
  const others = direction > 0 ? following : pages.slice(0, pages.indexOf(page)).toReversed();

  // A page can have no lines of this version.
  for (const other of others) {
    const lines = drawnLines(node, other, side);

    if (lines === undefined) {
      return undefined;
    }

    if (lines.length > 0) {
      return { page: other, line: direction > 0 ? 0 : lines.length - 1 };
    }
  }

  return undefined;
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
      const lines = linesOf(root, side);
      const line = lines.findIndex((row) => row.getBoundingClientRect().top >= top);
      const start = lines[line]?.getBoundingClientRect().top ?? bottom;

      if (start < bottom) {
        return { side, page: pageOf(host), line };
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
  const lines = drawnLines(node, from.page, side) ?? [];

  if (top === undefined) {
    return undefined;
  }

  const line = lines.findLastIndex((other) => other.getBoundingClientRect().top <= top);
  const found = lines[line];
  const isLevel = found?.getBoundingClientRect().top === top;
  const isChange = found?.dataset.lineType?.startsWith('change-') === true;

  return isLevel || isChange ? { page: from.page, line } : undefined;
};

/** The first or last line of a version that is all between two heights of the window. */
const lineAtEdge = (
  node: HTMLElement,
  side: Side,
  direction: number,
  [top, bottom]: readonly [number, number],
  pages: readonly number[],
): Line | undefined => {
  const isInside = (row: HTMLElement) => {
    const place = row.getBoundingClientRect();

    return place.top >= top && place.bottom <= bottom;
  };

  for (const page of direction > 0 ? pages.toReversed() : pages) {
    const lines = drawnLines(node, page, side) ?? [];
    const line = direction > 0 ? lines.findLastIndex(isInside) : lines.findIndex(isInside);

    if (line !== -1) {
      return { page, line };
    }
  }

  return undefined;
};

export const stretching = ({ node, pages, selected, show }: Context): Stretching => {
  const now = () => {
    const { picks, anchor, isDragging } = selected();
    const from = isDragging ? undefined : stretchOf(picks, anchor);

    return from && { ...from, picks };
  };

  const selectOne = ({ side, page, line }: LineOf): LineOf => {
    const one = wholeLines(side, { page, line }, { page, line });

    show([pickLines(one, one, pages())], one);

    return { side, page, line };
  };

  /** Selects from the line where the selection started to another one. */
  const selectTo = ({ picks, anchor, put }: Stretch & { picks: readonly Pick[] }, next: Line) => {
    const line = wholeLines(anchor.side, next, next);

    show([...picks.slice(0, -1), put(spanOf(anchor, line, pages()))], anchor);
  };

  return {
    selectLines(first, last) {
      const start = wholeLines(first.side, first, first);
      const end = wholeLines(first.side, last, last);

      show([pickLines(start, end, pages())], start);
    },
    selectLine: (line) => (selected().isDragging ? undefined : selectOne(line)),
    stretch(direction) {
      const from = now();

      if (!from) {
        return undefined;
      }

      const { side } = from.anchor;
      const next = lineAfter(node, side, from.end, direction, pages());

      if (next) {
        selectTo(from, next);
      }

      return { side, ...(next ?? from.end) };
    },
    step(direction) {
      const from = now();

      if (!from) {
        return undefined;
      }

      const { side } = from.anchor;
      const next = lineAfter(node, side, from.end, direction, pages());

      // Off screen, the lines around it are not drawn. The next press goes on once they are.
      return next || elementAt(node, side, from.end)
        ? selectOne({ side, ...(next ?? from.end) })
        : { side, ...from.end };
    },
    cross(side) {
      const from = now();

      if (!from || from.anchor.side === side) {
        return undefined;
      }

      const line = lineBesideIn(node, { side: from.anchor.side, ...from.end }, side);

      return line && selectOne({ side, ...line });
    },
    stretchTo(direction, top, bottom) {
      const from = now();
      const line = from && lineAtEdge(node, from.anchor.side, direction, [top, bottom], pages());

      if (!from || !line) {
        return;
      }

      const isFurther =
        direction > 0 ? isBefore(from.end, line, pages()) : isBefore(line, from.end, pages());

      if (isFurther) {
        selectTo(from, line);
      }
    },
  };
};
