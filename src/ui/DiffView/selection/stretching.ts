import type { Side } from '../layout/place.ts';
import { isBefore, linesOf, pageOf, spanOf, wholeLines } from './codeRange.ts';
import type { CodeRange, Line } from './codeRange.ts';
import { pickLines } from './picks.ts';
import type { Pick } from './picks.ts';

/** A line of one version. */
type LineOf = Line & { readonly side: Side };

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
  /** Selects the first line of the first of these that has one, and says which that is. */
  readonly selectLine: (ranges: readonly CodeRange[]) => LineOf | undefined;
  /** Moves the end of the last selected lines one line up or down, and says where it is then. */
  readonly stretch: (direction: number) => LineOf | undefined;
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

/** The first line that starts below a height of the window, in the new version if it is there. */
export const firstBelow = (node: HTMLElement, top: number): CodeRange | undefined => {
  for (const host of node.querySelectorAll('diffs-container')) {
    const root = host.shadowRoot;

    if (!root || host.getBoundingClientRect().bottom <= top) {
      continue;
    }

    for (const side of ['right', 'left'] as const) {
      const line = linesOf(root, side).findIndex((row) => row.getBoundingClientRect().top >= top);

      if (line !== -1) {
        const place = { page: pageOf(host), line };

        return wholeLines(side, place, place);
      }
    }
  }

  return undefined;
};

/**
 * The first line of a range. The range of a version without lines in a change can start at the end of
 * a page, and has no line then.
 */
const firstIn = (
  node: HTMLElement,
  { side, first, last }: CodeRange,
  pages: readonly number[],
): CodeRange | undefined => {
  if (!drawnLines(node, first.page, side)) {
    return wholeLines(side, first, first);
  }

  const start = lineAfter(node, side, { page: first.page, line: first.line - 1 }, 1, pages);
  const isIn = start !== undefined && !isBefore(last, start, pages);

  return isIn ? wholeLines(side, start, start) : undefined;
};

export const stretching = ({ node, pages, selected, show }: Context): Stretching => ({
  selectLines(first, last) {
    const start = wholeLines(first.side, first, first);
    const end = wholeLines(first.side, last, last);

    show([pickLines(start, end, pages())], start);
  },
  selectLine(ranges) {
    const line = ranges.map((range) => firstIn(node, range, pages())).find((one) => one);

    if (!line || selected().isDragging) {
      return undefined;
    }

    show([pickLines(line, line, pages())], line);

    return { side: line.side, ...line.first };
  },
  stretch(direction) {
    const { picks, anchor: started, isDragging } = selected();
    const from = isDragging ? undefined : stretchOf(picks, started);

    if (!from) {
      return undefined;
    }

    const { anchor, end, put } = from;
    const next = lineAfter(node, anchor.side, end, direction, pages());

    if (next) {
      const line = wholeLines(anchor.side, next, next);

      show([...picks.slice(0, -1), put(spanOf(anchor, line, pages()))], anchor);
    }

    return { side: anchor.side, ...(next ?? end) };
  },
});
