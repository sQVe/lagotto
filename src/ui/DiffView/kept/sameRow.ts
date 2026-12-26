import type { Row } from '../prose/markdown.ts';
import { keptTextOf } from '../prose/prose.ts';

interface SeenRow {
  readonly text: string;
  /** How far below the top of the screen it was, in pixels. */
  readonly top: number;
}

/** How many rows on each side of a row are compared, to tell it from others with the same text. */
const around = 6;

/** The rows above or below one, the closest first. */
const beside = (texts: readonly string[], place: number) => [
  texts.slice(Math.max(0, place - around), place).toReversed(),
  texts.slice(place + 1, place + 1 + around),
];

/** How alike the rows around two rows are. The closest ones say the most. */
const likeness = (one: ReturnType<typeof beside>, other: ReturnType<typeof beside>) =>
  one
    .flatMap((texts, side) =>
      texts.map((text, distance) => {
        const place = other[side]?.indexOf(text) ?? -1;

        return place === -1 ? 0 : 1 / (1 + distance + place);
      }),
    )
    .reduce((sum, part) => sum + part, 0);

/**
 * Finds the first of some rows that is still there, and how far below the top it was. Among rows
 * with the same text, it is the one with the most alike rows around it.
 */
export const findRow = (
  seen: readonly SeenRow[],
  rows: readonly Row[],
): { readonly row: Row; readonly top: number } | undefined => {
  const drawn = rows.filter((row) => !row.gap && keptTextOf(row).trim() !== '');
  const texts = drawn.map(keptTextOf);
  const inOrder = seen.toSorted((a, b) => a.top - b.top);
  const seenTexts = inOrder.map(({ text }) => text);

  for (const old of seen) {
    const here = beside(seenTexts, inOrder.indexOf(old));

    const [best] = drawn
      .flatMap((row, place) =>
        texts[place] === old.text ? [{ row, alike: likeness(here, beside(texts, place)) }] : [],
      )
      .toSorted((a, b) => b.alike - a.alike);

    if (best) {
      return { row: best.row, top: old.top };
    }
  }

  return undefined;
};
