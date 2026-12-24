import { blockKey, locate } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { Row } from '../prose/markdown.ts';

/** A block, and how far below the top of the screen it belongs. */
interface Kept {
  readonly block: Block;
  readonly distance: number;
}

/** The blocks on screen that belong to the same file as the one at the top. */
const seenFrom = (blocks: readonly Block[], first: number, end: number) => {
  const seen: Block[] = [];

  for (let place = first; place < blocks.length; place++) {
    const block = blocks[place];

    if (!block || block.top >= end || block.index !== blocks[first]?.index) {
      break;
    }

    seen.push(block);
  }

  return seen;
};

/** Finds what a block became: the gap that its lines went into, or the lines that came out of it. */
const successorOf = (block: Block, rows: readonly Row[], blocks: readonly Block[]) => {
  const place = block.row && (block.row.gap?.first ?? rows.indexOf(block.row));

  const holdsRow = ({ row }: Block) => {
    if (!row || place === undefined) {
      return false;
    }

    return row.gap ? row.gap.first <= place && row.gap.last >= place : rows[place] === row;
  };

  return blocks.find((other) => {
    if (other.index !== block.index) {
      return false;
    }

    return other.row ? holdsRow(other) : block.gap !== undefined && other.gap === block.gap;
  });
};

/**
 * Remembers the code on screen before other lines open or close. Finds the first of it that is still
 * there, or what the block at the top became.
 */
export const keptView = (
  before: Block[],
  { top, height }: { readonly top: number; readonly height: number },
  rowsOf: (index: number) => readonly Row[] | undefined,
): ((now: readonly Block[]) => Kept | undefined) => {
  const first = locate(before, top);
  const seen = seenFrom(before, first, top + height);

  return (now) => {
    const drawn = new Map(now.map((block) => [blockKey(block), block]));

    for (const old of seen) {
      const block = drawn.get(blockKey(old));

      if (block) {
        return { block, distance: old.top - top };
      }
    }

    const [start] = seen;
    const block = start && successorOf(start, rowsOf(start.index) ?? [], now);

    return block && { block, distance: 0 };
  };
};
