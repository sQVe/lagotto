import type { FileDiffMetadata } from '@pierre/diffs';

export const isWhole = ({ type }: Pick<FileDiffMetadata, 'type'>): boolean =>
  type === 'new' || type === 'deleted';

/**
 * Whether marks say something about a page. In a file that is new or removed as a whole, they would
 * be on every word.
 */
export const hasChangedWords = (diff: Pick<FileDiffMetadata, 'hunks' | 'type'>): boolean =>
  !isWhole(diff) &&
  diff.hunks.some(({ hunkContent }) => hunkContent.some(({ type }) => type === 'change'));
