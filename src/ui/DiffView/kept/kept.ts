import type { KeptLines } from '../gaps/gaps.ts';
import type { Change } from '../partMarks/currentStop.ts';
import type { SeenLine } from '../scroll/sameLine.ts';

/** What was on screen. */
export interface KeptPlace {
  /** The file at the top, or that of the line to hold. */
  readonly index: number;
  /** Whether the top of the screen is past the header of the file. */
  readonly isInside: boolean;
  /** How far past the start of the file the top of the screen is, in pixels. Less than 0 above it. */
  readonly past: number;
  /** Which page of the file was at the top. */
  readonly page: number;
  /** The code of the file on screen, unless its header is at the top. The first one found is held. */
  readonly lines: readonly SeenLine[];
  /** The same for a rendered document. */
  readonly rows: readonly { readonly text: string; readonly top: number }[];
  /** The files that start on screen, and how far below its top, in pixels. */
  readonly below: readonly { readonly index: number; readonly top: number }[];
}

/** What a filter left out, to go back to once it is listed again. */
export interface KeptLost {
  /** What was at the top, unless it is still there. */
  readonly place: KeptPlace | undefined;
  /** The file that the reader had picked. */
  readonly picked: number | undefined;
  /** The files that were in the diff, from the top down. */
  readonly order: readonly number[];
}

/** Where the reader is and what they opened, to go on from in a newer version of the review. */
export interface KeptReview {
  readonly place: KeptPlace | undefined;
  /** The file that is the current one, also when another is at the top. */
  readonly picked: number | undefined;
  /** The change of that file that the reader went to. */
  readonly change: Change | undefined;
  /** Whether each file is rendered, for those that can be. */
  readonly rendered: ReadonlyMap<number, boolean>;
  readonly opened: ReadonlyMap<number, KeptLines>;
  /** The text of the hidden rows that are open in documents. */
  readonly openedRows: ReadonlyMap<number, ReadonlySet<string>>;
  /** The files whose old version is the same as before, by their index now. */
  readonly sameBase: ReadonlySet<number>;
  /** Whether the closest line will do when the code is gone, instead of the start of its file. */
  readonly takesClosest?: boolean;
  /** Whether the place is that of the current change, to go on at the closest one in another diff. */
  readonly findsChange?: boolean;
  /** Nothing when the reader went elsewhere since. */
  readonly lost?: KeptLost | undefined;
  /** Where the reader was in files that a filter left out while each shows alone. */
  readonly alone?: readonly KeptLost[];
}

export interface VersionedFile {
  /** The id of the old version. */
  readonly old?: string;
  /** Differs from the one before when the diff does. */
  readonly version?: string;
}

/** What the reader sees now, before it is moved to another version. */
export interface SeenReview extends Omit<KeptReview, 'sameBase'> {
  /** The file that they scrolled to, when they picked none and it starts below the top. */
  readonly reached?: number | undefined;
}

/** For a review that replaces no other. */
export const nothingKept: KeptReview = {
  place: undefined,
  picked: undefined,
  change: undefined,
  rendered: new Map(),
  opened: new Map(),
  openedRows: new Map(),
  sameBase: new Set(),
};

const moveKeys = <V>(
  map: ReadonlyMap<number, V>,
  now: (index: number) => number | undefined,
): ReadonlyMap<number, V> => {
  const moved = Array.from(map).flatMap(([index, value]) => {
    const place = now(index);

    return place === undefined ? [] : [[place, value] as const];
  });

  return new Map(moved);
};

/** Moves what was kept to where the files are now. Lines stay open only over the same old version. */
export const moveKept = (
  { place, picked, reached, change, rendered, opened, openedRows }: SeenReview,
  before: readonly VersionedFile[],
  after: readonly VersionedFile[],
  { now, near }: Record<'now' | 'near', (index: number) => number | undefined>,
): KeptReview => {
  const sameBase = new Set(
    before.flatMap(({ old }, index) => {
      const own = now(index);

      return old !== undefined && own !== undefined && after[own]?.old === old ? [own] : [];
    }),
  );

  const nowIfSame = (index: number) => {
    const own = now(index);

    return own !== undefined && sameBase.has(own) ? own : undefined;
  };

  /** Whether a file is still listed with the same diff. */
  const hasSameDiff = (index: number) => {
    const version = before[index]?.version;
    const own = now(index);
    const isListed = own !== undefined && near(index) === own;

    return isListed && version !== undefined && after[own]?.version === version;
  };

  const below = (place?.below ?? []).flatMap((file) => {
    const index = now(file.index);

    return index === undefined || near(file.index) !== index ? [] : [{ ...file, index }];
  });

  const next = place && near(place.index);
  const current = picked ?? reached;
  const stays = place !== undefined && next !== undefined && next === now(place.index);
  const start = { isInside: false, past: 0, page: 0, lines: [], rows: [], below: [] };
  const elsewhere = next === undefined ? undefined : { ...start, index: next };

  return {
    place: stays ? { ...place, index: next, below } : elsewhere,
    // Near the end of the review, a short file cannot reach the top, even if it was there before.
    picked: current === undefined ? next : near(current),
    rendered: moveKeys(rendered, now),
    // In another diff, the same number can be another change.
    change: picked !== undefined && hasSameDiff(picked) ? change : undefined,
    opened: moveKeys(opened, nowIfSame),
    openedRows: moveKeys(openedRows, nowIfSame),
    sameBase,
  };
};
