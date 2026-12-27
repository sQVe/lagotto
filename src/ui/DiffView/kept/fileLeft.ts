import type { KeptReview, VersionedFile } from './kept.ts';

interface File extends VersionedFile {
  readonly path: string;
  readonly status: string;
}

interface Given {
  readonly files: readonly File[];
  /** The file to start at. */
  readonly startsAt?: number;
  /** Whether a load brings the edits again, while the reader is among them. */
  readonly takesClosest?: boolean;
}

const isSame = (one: File | undefined, other: File) =>
  one?.path === other.path && one.status === other.status;

const isSameDiff = (one: File | undefined, other: File) =>
  isSame(one, other) && one?.old === other.old && one?.version === other.version;

const has = ({ files }: Given, file: File) => files.some((other) => isSame(other, file));

const move = <V>(from: ReadonlyMap<number, V>, before: number, now: number) => {
  const value = from.get(before);

  return value === undefined ? [] : [[now, value] as const];
};

/** Remembers the place in a file that the next version of the review lacks, to go back to it. */
export const fileLeft = (): {
  /** Takes what the reader sees just before another version takes its place. */
  readonly leave: (before: Given, kept: KeptReview, next: Given) => void;
  /** What to go on from, when a version starts at that file. */
  readonly backTo: (next: Given, kept: KeptReview) => KeptReview | undefined;
} => {
  let left: { readonly file: File; readonly kept: KeptReview } | undefined;

  return {
    leave: (before, kept, next) => {
      // The way back still leads to where the reader came from.
      if (next.takesClosest === true) {
        return;
      }

      // On the way back to the file, the one between is not the place to remember.
      if (left && !has(before, left.file) && isSame(next.files[next.startsAt ?? -1], left.file)) {
        return;
      }

      const file = before.files[kept.place?.index ?? -1];

      left = file && !has(next, file) ? { file, kept } : undefined;
    },
    backTo: ({ files, startsAt = -1 }, kept) => {
      if (!left || !isSameDiff(files[startsAt], left.file)) {
        return undefined;
      }

      const { place, picked, change, rendered, opened, openedRows } = left.kept;

      if (!place || (picked ?? place.index) !== place.index) {
        return undefined;
      }

      return {
        ...kept,
        place: { ...place, index: startsAt, below: [] },
        picked: startsAt,
        change,
        rendered: new Map([...kept.rendered, ...move(rendered, place.index, startsAt)]),
        opened: new Map([...kept.opened, ...move(opened, place.index, startsAt)]),
        openedRows: new Map([...kept.openedRows, ...move(openedRows, place.index, startsAt)]),
        sameBase: new Set([...kept.sameBase, startsAt]),
        lost: undefined,
      };
    },
  };
};
