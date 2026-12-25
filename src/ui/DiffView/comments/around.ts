import type { LineRange } from '../../../core/lineRanges.ts';
import type { Gap, Gaps } from '../gaps/gaps.ts';
import type { Block } from '../layout/reviewLayout.ts';
import type { After } from './lines.ts';

export interface Around {
  readonly isFirst: boolean;
  readonly after: After;
}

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

  if (next?.index !== block.index || next.page < 0) {
    return { isFirst, after: 'end' };
  }

  const { hidden } = next.rows === undefined ? gaps.partsOf(next.index, next.gap ?? 0) : {};

  return { isFirst, after: hidden ? hiddenLines(hidden) : 'page' };
};
