import type { LineRange } from '../../../core/lineRanges.ts';
import type { Gap, Gaps } from '../gaps/gaps.ts';
import { isGap } from '../layout/reviewLayout.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { Around } from './lines.ts';

/** The numbers of hidden lines in both versions. */
export const hiddenLines = ({
  old,
  next,
  lines,
}: Pick<Gap, 'old' | 'next' | 'lines'>): Readonly<Record<'old' | 'new', LineRange>> => ({
  old: [old, old + lines - 1] as const,
  new: [next, next + lines - 1] as const,
});

/** What is around a page of code in its file, because hidden lines can have comments. */
export const aroundOf = (
  blocks: readonly Block[],
  gaps: Pick<Gaps, 'partsOf'>,
  block: Block,
): Around => {
  const place = blocks.indexOf(block);
  const next = blocks[place + 1];

  const start = blocks.findIndex(({ index, rows }) => index === block.index && rows !== undefined);

  const isFirst = start === place;

  const hiddenIn = (beside: Block | undefined) => {
    const isOwn = beside?.index === block.index && isGap(beside);
    const { hidden } = isOwn ? gaps.partsOf(beside.index, beside.gap ?? 0) : {};

    return hidden && hiddenLines(hidden);
  };

  const before = hiddenIn(blocks[place - 1]);

  if (next?.index !== block.index || next.page < 0) {
    return { isFirst, before, after: 'end' };
  }

  return { isFirst, before, after: hiddenIn(next) ?? 'page' };
};
