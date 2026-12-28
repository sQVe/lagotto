import type { Covered, FoundLine, NamedPlace } from '../../../../core/review.ts';
import { unchangedStatus } from '../../../../core/review.ts';
import type { PlaceToCopy } from '../../definition.ts';

type Place = typeof PlaceToCopy.Type;

interface Found {
  readonly index: number;
  readonly covered: typeof Covered.Type;
}

type Files = readonly { readonly path: string; readonly status: string }[];

const oneLine = (line: number, under: 'old' | 'new'): typeof Covered.Type => {
  const range = [[line, line]] as const;

  return {
    lines: under === 'old' ? { old: range, new: [] } : { old: [], new: range },
    under,
  };
};

/** Lines in files of the review. */
export const placesIn = (files: Files, found: readonly Found[]): readonly Place[] =>
  found.flatMap(({ index, covered }) => {
    const file = files[index];

    return file ? [{ index, covered, path: file.path, status: file.status }] : [];
  });

/** Lines in a file that the review leaves alone. */
export const placeAlone = (path: string, covered: typeof Covered.Type): Place => ({
  path,
  status: unchangedStatus,
  covered,
});

/** The line of a match. */
export const placeOfMatch = (
  files: Files,
  match: typeof FoundLine.Type | undefined,
): readonly Place[] => {
  if (!match) {
    return [];
  }

  const { file: index, kind, line } = match;

  const under = kind === 'removed' ? 'old' : 'new';

  return placesIn(files, [{ index, covered: oneLine(line, under) }]);
};

/** The line where a name is defined or used, in the version that was searched. */
export const placeOfName = (
  files: Files,
  place: typeof NamedPlace.Type | undefined,
  side: 'before' | 'after',
): readonly Place[] => {
  if (!place) {
    return [];
  }

  const { file: index, path, line } = place;
  const under = side === 'before' ? 'old' : 'new';
  const covered = oneLine(line, under);

  return index === undefined ? [placeAlone(path, covered)] : placesIn(files, [{ index, covered }]);
};
