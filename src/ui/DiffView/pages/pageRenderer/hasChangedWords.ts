import type { FileDiffMetadata } from '@pierre/diffs';

import type { ChangedPart } from './changedWords.ts';

export const isWhole = ({ type }: Pick<FileDiffMetadata, 'type'>): boolean =>
  type === 'new' || type === 'deleted';

/**
 * Whether marks say something about a page. In a file that is new or removed as a whole, they would
 * be on every word.
 */
export const hasChangedWords = (diff: Pick<FileDiffMetadata, 'hunks' | 'type'>): boolean =>
  !isWhole(diff) &&
  diff.hunks.some(({ hunkContent }) => hunkContent.some(({ type }) => type === 'change'));

/** Whether no word of a line stayed the same, whatever its signs did. The parts go from left to right. */
export const isAllChanged = (
  text: string,
  parts: readonly Pick<ChangedPart, 'start' | 'end'>[],
): boolean => {
  const starts = [...parts.map(({ start }) => start), text.length];
  const kept = starts.map((start, place) => text.slice(parts[place - 1]?.end ?? 0, start));

  return !/[\p{L}\p{N}_]/u.test(kept.join(' '));
};
