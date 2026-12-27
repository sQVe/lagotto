import { byReadingOrder, classify, folderOrder } from '../core/fileGroups.ts';
import type { ReadingPlace } from '../core/review.ts';
import { nearestNow, sameFiles, stillListed } from './reload/sameFiles.ts';

type Group = ReturnType<typeof classify>['group'];

interface ReviewedFile {
  readonly path: string;
  readonly from?: string;
  readonly status: string;
  /** The host goes by more than the name. */
  readonly group: Group;
}

const kindOrder = (files: readonly Pick<ReviewedFile, 'path' | 'group'>[]) =>
  Array.from(files.entries())
    .toSorted(([, left], [, right]) => byReadingOrder(left, right))
    .map(([index]) => index);

/** The file that the reader left the review in, or the closest one that is listed when it is gone. */
export const fileAt = (
  { files: before, index, picked = index }: Pick<ReadingPlace, 'files' | 'index' | 'picked'>,
  files: readonly ReviewedFile[],
  listed: readonly number[],
  grouping: 'folder' | 'kind',
): number | undefined => {
  const file = before[picked];

  if (!file) {
    return undefined;
  }

  const same = sameFiles([file], files);
  const now = stillListed(same, listed)(0);

  if (now !== undefined) {
    return now;
  }

  // A file that is gone goes back among the others, to see what is beside it.
  const left = same.now(0) ?? files.length;
  const isGone = left === files.length;
  const all = isGone ? [...files, { ...file, group: classify(file.path).group }] : files;
  const isListed = new Set(listed);
  const order = grouping === 'folder' ? folderOrder(all) : kindOrder(all);
  const beside = { now: (own: number) => (isListed.has(own) ? own : undefined) };

  return nearestNow(beside, order, left);
};
