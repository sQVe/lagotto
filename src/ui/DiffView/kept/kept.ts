import type { KeptLines } from '../gaps/gaps.ts';
import type { SeenLine } from '../scroll/sameLine.ts';

/** What was on screen. */
export interface KeptPlace {
  /** The file at the top. */
  readonly index: number;
  /** Whether the top of the screen is past the header of the file. */
  readonly isInside: boolean;
  /** How far past the start of the file the top of the screen is, in pixels. */
  readonly past: number;
  /** Which page of the file was at the top. */
  readonly page: number;
  /** The code of the file on screen, unless its header is at the top. */
  readonly lines: readonly SeenLine[];
  /** The same for a rendered document. */
  readonly rows: readonly { readonly text: string; readonly top: number }[];
  /** The files that start on screen, and how far below its top, in pixels. */
  readonly below: readonly { readonly index: number; readonly top: number }[];
}

/** What a filter left out, to go back to once it is listed again. */
interface KeptLost {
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
  /** The file that is the current one although another is at the top. */
  readonly picked: number | undefined;
  /** Whether each file is rendered, for those that can be. */
  readonly rendered: ReadonlyMap<number, boolean>;
  readonly opened: ReadonlyMap<number, KeptLines>;
  /** The text of the hidden rows that are open in documents. */
  readonly openedRows: ReadonlyMap<number, ReadonlySet<string>>;
  /** The files whose old version is the same as before, by their index now. */
  readonly sameBase: ReadonlySet<number>;
  /** Nothing when the reader went elsewhere since. */
  readonly lost?: KeptLost | undefined;
}

interface VersionedFile {
  /** The id of the old version. */
  readonly old?: string;
}

/** For a review that replaces no other. */
export const nothingKept: KeptReview = {
  place: undefined,
  picked: undefined,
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
  { place, picked, rendered, opened, openedRows }: Omit<KeptReview, 'sameBase'>,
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

  const below = (place?.below ?? []).flatMap((file) => {
    const index = now(file.index);

    return index === undefined || near(file.index) !== index ? [] : [{ ...file, index }];
  });

  const next = place && near(place.index);
  const stays = place !== undefined && next !== undefined && next === now(place.index);
  const start = { isInside: false, past: 0, page: 0, lines: [], rows: [], below: [] };
  const elsewhere = next === undefined ? undefined : { ...start, index: next };

  return {
    place: stays ? { ...place, index: next, below } : elsewhere,
    picked: picked === undefined ? undefined : now(picked),
    rendered: moveKeys(rendered, now),
    opened: moveKeys(opened, nowIfSame),
    openedRows: moveKeys(openedRows, nowIfSame),
    sameBase,
  };
};

/** Does the same, and moves what a filter left out as well. */
export const moveKeptAndLost = (
  kept: Omit<KeptReview, 'sameBase'>,
  before: readonly VersionedFile[],
  after: readonly VersionedFile[],
  {
    now,
    near,
    nearIn,
  }: {
    readonly now: (index: number) => number | undefined;
    /** The closest file that is listed. */
    readonly near: (index: number) => number | undefined;
    /** The closest file of these that is still there, listed or not. */
    readonly nearIn: (order: readonly number[], index: number) => number | undefined;
  },
): KeptReview => {
  const moved = moveKept(kept, before, after, { now, near });
  const { lost } = kept;

  if (!lost) {
    return moved;
  }

  const own = { now, near: (index: number) => nearIn(lost.order, index) };
  const { place, picked } = moveKept({ ...kept, ...lost }, before, after, own);

  return {
    ...moved,
    // A file that only shows because of the filter must not keep the reader from going back.
    picked: kept.picked === undefined ? undefined : moved.picked,
    lost: { place, picked, order: lost.order.flatMap((index) => now(index) ?? []) },
  };
};
