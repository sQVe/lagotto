import type { ReadingPlace } from '../../../core/review.ts';
import type { KeptReview } from './kept.ts';
import { leftPlace } from './leftPlaces.ts';
import { placeToOpen } from './readingPlace.ts';

/** What a diff is asked to show at first. */
interface Given {
  readonly version: number;
  readonly files: Parameters<typeof placeToOpen>[1];
  readonly listed: readonly number[];
  readonly target: number;
  readonly act: string;
  readonly aside?: boolean;
  readonly line?: unknown;
  readonly place?: ReadingPlace | undefined;
}

/** Whether what shows beside the diff starts at a line, and not where the reader left it. */
export const startsAtLine = ({ aside, act, line }: Given): boolean =>
  aside === true && act === 'line' && line !== undefined;

/** The one file that shows beside the main diff. */
export const asideOf = ({
  version,
  files,
  listed,
  aside,
}: Given): { readonly version: number; readonly path: string } | undefined => {
  const file = files[listed[0] ?? 0];

  return aside === true && file ? { version, path: file.path } : undefined;
};

/** Where the reader left what this shows, when they were in it before. */
export const placeBefore = (given: Given): KeptReview | undefined => {
  const { files, listed, target, place } = given;
  const beside = asideOf(given);

  if (beside) {
    return startsAtLine(given) ? undefined : leftPlace(beside);
  }

  return place && placeToOpen(place, files, listed, target);
};
