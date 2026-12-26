import type { Side } from '../layout/place.ts';
import { linesOf } from '../selection/codeRange.ts';
import { signedLines } from '../selection/copiedText.ts';
import { boundsAt } from './heldLine.ts';

interface PageLine {
  /** Its number in its version of the file. */
  readonly number: number;
  readonly text: string;
  /** Whether only its own version has it. */
  readonly isChanged: boolean;
  /** The number that an unchanged line of the old version has in the new one. */
  readonly newNumber?: number;
}

/** The lines of each version on a page, from the top down. */
type PageLines = Readonly<Record<Side, readonly PageLine[]>>;

export interface ReadPage {
  readonly page: number;
  readonly lines: PageLines;
}

/** A line on screen. An unchanged line counts as one of the old version, whose numbers last longer. */
export interface SeenLine extends PageLine {
  readonly side: Side;
  /** Its first character on screen. */
  readonly offset: number;
  /** How far below the edge that character is, in pixels. */
  readonly top: number;
  /** The same for the top of the line, which has some room above its text. */
  readonly start: number;
}

interface Placed extends PageLine {
  readonly page: number;
  readonly line: number;
}

/** The lines of one version that can be found again. */
interface Known {
  readonly list: readonly Placed[];
  readonly byText: ReadonlyMap<string, readonly number[]>;
}

/** How many lines around a line are compared, to tell it from others with the same text. */
const around = 12;

const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/mu;

export const readLines = (text: string): PageLines => {
  const start = header.exec(text);
  const left: PageLine[] = [];
  const right: PageLine[] = [];
  let old = Number(start?.[1] ?? 1);
  let next = Number(start?.[2] ?? 1);

  for (const signed of signedLines(text)) {
    const [sign] = signed;
    const line = { text: signed.slice(1), isChanged: sign !== ' ' };

    if (sign !== '+') {
      left.push({ ...line, number: old++, ...(sign !== '-' && { newNumber: next }) });
    }

    if (sign !== '-') {
      right.push({ ...line, number: next++ });
    }
  }

  return { left, right };
};

/** The lines of a drawn page that show between two edges, unsorted. */
export const seenOn = (
  root: ShadowRoot,
  lines: PageLines,
  edges: { readonly top: number; readonly bottom: number },
): readonly (SeenLine & { readonly line: number })[] =>
  (['left', 'right'] as const).flatMap((side) =>
    linesOf(root, side).flatMap((element, line) => {
      const own = lines[side][line];

      const isUnchangedCopy = side === 'right' && own?.isChanged === false;

      if (!own || isUnchangedCopy) {
        return [];
      }

      const { top, bottom } = element.getBoundingClientRect();
      const isSeen = bottom >= edges.top + 1 && top < edges.bottom;

      if (!isSeen) {
        return [];
      }

      const text = boundsAt(element, 0).top - edges.top;

      return [{ ...own, side, line, offset: 0, top: text, start: top - edges.top }];
    }),
  );

const isTelling = (text: string) => /[\p{L}\p{N}]/u.test(text);

const listLines = (pages: readonly ReadPage[], side: Side): readonly Placed[] =>
  pages.flatMap(({ page, lines }) => lines[side].map((own, line) => ({ ...own, page, line })));

/** How many of the lines around a line were around it before. A lone brace says little for sure. */
const countAlike = (
  line: SeenLine,
  index: number,
  list: readonly Placed[],
  seen: ReadonlyMap<number, string>,
  isSure: boolean,
) => {
  let alike = 0;

  for (let step = -around; step <= around; step++) {
    const text = step === 0 ? undefined : list[index + step]?.text;
    const isAlike = text !== undefined && seen.get(line.number + step) === text;
    const tells = !isSure || isTelling(text ?? '');

    alike += Number(isAlike && tells);
  }

  return alike;
};

/** Finds the line with the same text that has the most of the same lines around it. */
const findByText = (
  line: SeenLine,
  seen: ReadonlyMap<number, string>,
  { list, byText }: Known,
  isSure: boolean,
) => {
  const places = byText.get(line.text) ?? [];

  const [best] = places
    .flatMap((index) => {
      const place = list[index];
      const alike = countAlike(line, index, list, seen, isSure);

      return place ? [{ place, alike, distance: Math.abs(place.number - line.number) }] : [];
    })
    .toSorted((a, b) => b.alike - a.alike || a.distance - b.distance);

  const isAlone = places.length === 1 && !isSure;

  return isAlone || (best?.alike ?? 0) > 0 ? best?.place : undefined;
};

/**
 * Finds the first line from the top of the screen that a newer diff still has. To be sure of one that
 * is found by its text, a line around it has to be the same too. Otherwise the only one will do. In
 * another view of the same code, a line can be unchanged in one and added in the other.
 */
export const findAgain = (
  seen: readonly SeenLine[],
  pages: readonly ReadPage[],
  isSameBase: boolean,
  { isSure = false, isSameCode = false } = {},
): { readonly line: SeenLine; readonly page: number; readonly place: number } | undefined => {
  const sides = {
    left: listLines(pages, 'left'),
    right: listLines(pages, 'right'),
  };

  /** The unchanged lines are around the added ones too. */
  const textsOf = (side: Side) =>
    new Map(
      seen.flatMap((line) => {
        const number = line.side === side ? line.number : line.newNumber;

        return number === undefined ? [] : [[number, line.text] as const];
      }),
    );

  const search = (side: Side) => {
    const list = sides[side];
    const places = Map.groupBy(list.keys(), (index) => list[index]?.text ?? '');

    return { list, byText: places, texts: textsOf(side) };
  };

  const known = { left: search('left'), right: search('right') };
  const byNumber = (line: SeenLine) => sides.left.find(({ number }) => number === line.number);

  const byText = (line: SeenLine) =>
    isTelling(line.text)
      ? findByText(line, known[line.side].texts, known[line.side], isSure)
      : undefined;

  const asAdded = (line: SeenLine) => {
    const isUnchanged = line.side === 'left' && !line.isChanged;

    return isSameCode && isUnchanged && isTelling(line.text)
      ? findByText(line, known.left.texts, known.right, isSure)
      : undefined;
  };

  for (const line of seen) {
    const place = line.side === 'left' && isSameBase ? byNumber(line) : byText(line);

    if (place) {
      return { line, page: place.page, place: place.line };
    }

    const added = asAdded(line);

    if (added) {
      return { line: { ...line, side: 'right' }, page: added.page, place: added.line };
    }
  }

  return undefined;
};
