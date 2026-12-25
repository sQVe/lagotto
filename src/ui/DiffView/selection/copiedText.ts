import type { Side } from '../layout/place.ts';
import type { Row } from '../prose/markdown.ts';
import { inOrder, pagesBetween } from './codeRange.ts';
import type { CodeRange, Point } from './codeRange.ts';
import type { Pick } from './picks.ts';

export type Read = (index: number, signal?: AbortSignal) => Promise<string>;

interface Copyable {
  /** The pages on screen, from the top down. */
  readonly pages: readonly number[];
  readonly read: Read;
  readonly signal?: AbortSignal;
}

/** A line of a page with its sign, and how many lines of each version are above it there. */
interface SignedLine {
  readonly page: number;
  readonly left: number;
  readonly right: number;
  readonly text: string;
}

interface PagedRange extends CodeRange {
  readonly pages: ReadonlySet<number>;
}

/** The lines of a page, each with its sign. */
export const signedLines = (text: string): readonly string[] => {
  // Search by LF only: a multiline regex also starts lines after U+2028 and U+2029.
  const header = text.startsWith('@@ ') ? -1 : text.indexOf('\n@@ ');

  if (header === -1 && !text.startsWith('@@ ')) {
    return [];
  }

  return text
    .slice(header + 1)
    .split('\n')
    .filter((line) => /^[ +-]/u.test(line));
};

const isOn = (side: Side, line: string) => {
  const other = side === 'right' ? '-' : '+';

  return !line.startsWith(other);
};

const lines = (text: string, side: Side) =>
  signedLines(text)
    .filter((line) => isOn(side, line))
    .map((line) => line.slice(1));

const readRange = async function* ({ pages, read, signal }: Copyable) {
  for (const page of pages) {
    yield read(page, signal);
  }
};

export const selectedText = async (
  anchor: Point,
  focus: Point,
  side: Side,
  copyable: Copyable,
): Promise<string> => {
  const { pages } = copyable;
  const [first, last] = inOrder(anchor, focus, pages);
  // Taken before the first read, so a filter used while pages load cannot change what is copied.
  const range = pagesBetween(anchor, focus, pages);
  const result: string[] = [];

  let place = 0;

  for await (const source of readRange({ ...copyable, pages: range })) {
    const page = range[place];
    const rows = lines(source, side);

    for (const [line, text] of rows.entries()) {
      if (page === first.page && line < first.line) {
        continue;
      }

      if (page === last.page && line > last.line) {
        break;
      }

      const from = page === first.page && line === first.line ? first.offset : 0;
      const to = page === last.page && line === last.line ? last.offset : text.length;

      result.push(text.slice(from, to));
    }

    place++;
  }

  return result.join('\n');
};

const countLines = (page: number, source: string): readonly SignedLine[] => {
  let left = 0;
  let right = 0;

  return signedLines(source).map((text) => {
    const line = { page, left, right, text };

    left += Number(isOn('left', text));
    right += Number(isOn('right', text));

    return line;
  });
};

const hasLine = ({ side, first, last, pages }: PagedRange, line: SignedLine) => {
  if (!pages.has(line.page) || !isOn(side, line.text)) {
    return false;
  }

  const from = line.page === first.page ? first.line : 0;
  const to = line.page === last.page ? last.line : Infinity;

  return line[side] >= from && line[side] <= to;
};

/** The new version of what was picked as one, or the old one when only that has changed lines. */
const versionToCopy = (ranges: readonly PagedRange[], read: readonly SignedLine[]) => {
  const left = ranges.filter(({ side }) => side === 'left');
  const right = ranges.filter(({ side }) => side === 'right');

  const isAdding = read.some(
    (line) => line.text.startsWith('+') && right.some((range) => hasLine(range, line)),
  );

  return left.length === 0 || isAdding ? right : left;
};

/** The text of some picks, down the screen. */
export const pickedText = async (
  picks: readonly Pick[],
  copyable: Copyable,
  /** Where a page or a block is, counted down the screen. */
  placeOf: (part: number | Row) => number,
): Promise<string> => {
  const { pages } = copyable;

  // Taken before the first read, so a filter used while pages load cannot change what is copied.
  const code = picks
    .filter((pick) => pick.kind === 'code')
    .map(({ ranges }) =>
      ranges.map(({ side, first, last }): PagedRange => {
        const own = new Set(pagesBetween(first, last, pages));

        return { side, first, last, pages: own };
      }),
    );

  const parts = picks
    .filter((pick) => pick.kind === 'blocks')
    .map(({ blocks: [first], text }) => ({ place: first ? placeOf(first) : 0, text }));

  const all = code.flat().flatMap((range) => Array.from(range.pages));
  const touched = new Set(all);
  const needed = pages.filter((page) => touched.has(page));
  const places = new Map(needed.map((page) => [page, placeOf(page)]));
  const read: SignedLine[] = [];
  let next = 0;

  for await (const source of readRange({ ...copyable, pages: needed })) {
    read.push(...countLines(needed[next] ?? 0, source));
    next++;
  }

  const chosen = code.flatMap((ranges) => versionToCopy(ranges, read));

  const copied = read
    .filter((line) => chosen.some((range) => hasLine(range, line)))
    .map(({ page, text }) => ({ place: places.get(page) ?? 0, text: text.slice(1) }));

  return [...copied, ...parts]
    .toSorted((a, b) => a.place - b.place)
    .map(({ text }) => text)
    .join('\n');
};
