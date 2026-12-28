import { Struct } from 'effect';

import type { ReadingPlace } from '../../../core/review.ts';
import { sameFiles, stillListed } from '../../reload/sameFiles.ts';
import { moveKept, nothingKept } from './kept.ts';
import type { KeptReview, SeenReview } from './kept.ts';

type PlacedFile = ReadingPlace['files'][number];

const mostLines = 24;
const mostRows = 8;
const mostBelow = 8;

/** Lines longer than this are most often generated, and others around them tell the place too. */
const longestLine = 400;
const longestRow = 2000;

/** Says where the reader is, small enough to save each time they stop scrolling. */
export const placeToSave = (
  { place, reached, picked = reached }: Pick<SeenReview, 'place' | 'picked' | 'reached'>,
  files: readonly PlacedFile[],
): ReadingPlace | undefined => {
  if (!place) {
    return undefined;
  }

  const below = place.below.slice(0, mostBelow);
  const indices = [place.index, picked ?? place.index, ...below.map(({ index }) => index)];
  const named = Array.from(new Set(indices));

  const saved = named.flatMap((index) => {
    const file = files[index];

    return file ? [file] : [];
  });

  if (saved.length < named.length) {
    return undefined;
  }

  return {
    files: saved.map((file) => Struct.pick(file, ['path', 'status', 'from', 'old'])),
    ...(picked !== undefined && { picked: named.indexOf(picked) }),
    index: 0,
    isInside: place.isInside,
    past: place.past,
    // Without code on screen, there is no page.
    page: Number.isFinite(place.page) ? place.page : 0,
    lines: place.lines.filter(({ text }) => text.length <= longestLine).slice(0, mostLines),
    rows: place.rows.filter(({ text }) => text.length <= longestRow).slice(0, mostRows),
    below: below.map(({ index, top }) => ({ index: named.indexOf(index), top })),
  };
};

/** What to go on from in a review that the reader left earlier. */
export const placeToOpen = (
  { files: before, picked, ...place }: ReadingPlace,
  files: readonly PlacedFile[],
  listed: readonly number[],
  /** The closest listed file, for one that is gone. */
  nearest: number,
): KeptReview => {
  const same = sameFiles(before, files);
  const now = stillListed(same, listed);
  const near = (index: number) => now(index) ?? nearest;

  const kept = { ...nothingKept, place, picked };

  return { ...moveKept(kept, before, files, { now: same.now, near }), takesClosest: true };
};
