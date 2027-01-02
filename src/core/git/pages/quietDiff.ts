import { Effect } from 'effect';
import type { PlatformError } from 'effect';

import { addLines, countLines, noLines } from '../../lineRanges.ts';
import type { Lines } from '../../lineRanges.ts';
import type { ReviewError } from '../../review.ts';
import { changesWhitespace, hidesWhitespace, isOnlyWhitespace } from '../whitespace.ts';
import type { Slice } from './pager.ts';
import { startsOf } from './pages.ts';
import type { Entry, PatchIndex, Quiet } from './pages.ts';
import { readPatch } from './snapshot.ts';
import type { Snapshot } from './snapshot.ts';

const blank: Slice = {
  spans: [],
  left: 0,
  right: 0,
  deletions: 0,
  additions: 0,
  text: 'Only whitespace changed',
};

const canHide = ({ path, from = path, status, old, additions, deletions }: Entry) => {
  const isKept = status === 'M' || status === 'R';
  // A link has no old code, and a space in its target is part of a name.
  const isCode = old !== undefined && additions + deletions > 0;

  return isKept && isCode && [path, from].every(hidesWhitespace);
};

const isAlike = (one: Quiet['shown'], other: Quiet['shown']) =>
  JSON.stringify(one) === JSON.stringify(other);

/** The lines of a diff that the reader has to view. */
const readable = ({ changed = noLines, commented = [] }: Entry): Lines =>
  addLines(changed, { old: [], new: commented });

/** Copies the pages of a quiet diff behind all others, and describes them. */
const describeQuiet = (
  file: Entry,
  other: Entry | undefined,
  { slices, from }: { slices: Slice[]; from: readonly Slice[] },
): Quiet => {
  const all = readable(file);
  const shown = other ? readable(other) : noLines;

  const take = (pages: Pick<Quiet, 'first' | 'pages'>) => {
    const own = from.slice(pages.first, pages.first + pages.pages.length);
    const first = slices.length;

    own.forEach((slice) => slices.push(slice));

    return { first, own };
  };

  const whole = startsOf(slices.slice(file.first, file.first + file.pages.length));

  if (!other || countLines(shown) === 0) {
    const first = slices.push(blank) - 1;

    return {
      first,
      pages: [1],
      additions: 0,
      deletions: 0,
      shown,
      all,
      starts: { quiet: startsOf([blank]), whole },
    };
  }

  const { pages, breaks, stops, edits, moves, gaps, headings } = other;
  const { additions, deletions, unified, commented } = other;

  const { first, own } = take(other);

  return {
    first,
    pages,
    ...(breaks ? { breaks } : {}),
    ...(stops ? { stops } : {}),
    ...(edits ? { edits } : {}),
    ...(moves ? { moves } : {}),
    ...(commented ? { commented } : {}),
    ...(gaps ? { gaps } : {}),
    ...(headings ? { headings } : {}),
    ...(unified ? { unified: { ...unified, first: take(unified).first } } : {}),
    additions,
    deletions,
    shown,
    all,
    starts: { quiet: startsOf(own), whole },
  };
};

/**
 * Adds to each file its diff without whitespace changes, when that hides something. Git read the
 * files once for each diff, so the two only belong together when they are of the same content.
 */
export const addQuiet: (
  files: readonly Entry[],
  quiet: PatchIndex,
  snapshot: Snapshot & { readonly slices: Slice[] },
) => Effect.Effect<void, PlatformError.PlatformError | ReviewError> = Effect.fn('addQuiet')(
  function* (files, quiet, snapshot) {
    const others = new Map(quiet.files.map((other) => [other.header, other]));

    for (const file of files.filter(canHide)) {
      const other = others.get(file.header);
      const shown = other?.changed ?? noLines;
      const all = file.changed ?? noLines;
      const isSame = !other || other.ids === file.ids;
      // Git can also find a longer way to say the same.
      const isLonger = countLines(shown) > countLines(all);

      if (!isSame || isLonger || isAlike(shown, all)) {
        continue;
      }

      // Without lines, the quiet diff does not say why: Git can also have taken the file as binary.
      // With them, it can still differ only because Git matched the lines in another way.
      const check = countLines(shown) > 0 ? changesWhitespace : isOnlyWhitespace;

      if (check(yield* readPatch(snapshot, file))) {
        const pages = { slices: snapshot.slices, from: quiet.slices };

        file.quiet = describeQuiet(file, other, pages);
      }
    }
  },
);
