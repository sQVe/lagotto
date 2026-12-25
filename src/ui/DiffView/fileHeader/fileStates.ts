import type { FileState } from './fileHeader.ts';

/** The files that changed after the reader viewed or cleared them. */
interface Since {
  readonly changed: readonly number[];
  readonly cleared: readonly { readonly index: number; readonly changed: boolean }[];
}

/** The files that the reviewer has viewed, and those that changed since. */
export interface Viewed extends Since {
  readonly viewed: readonly number[];
  /** The files in Review, in order. */
  readonly waiting: readonly number[];
}

/** What decides the state of each file. */
export interface States {
  /** The files that are out of date, and whether each still differs from the base. */
  readonly newer: readonly { readonly index: number; readonly differs: boolean }[];
  /** The files that came with the last load. */
  readonly updated: readonly number[];
}

export interface FileStates {
  readonly viewed: ReadonlySet<number>;
  readonly isViewed: (index: number) => boolean;
  /** Whether a file waits in Review, and whether it is the last one there. */
  readonly isWaiting: (index: number) => boolean;
  readonly isLast: (index: number) => boolean;
  readonly of: (index: number) => FileState | undefined;
  readonly mark: (next: Viewed) => void;
  readonly say: (next: States) => void;
}

const sinceOf = ({ changed, cleared }: Since) => {
  const again = cleared.filter((file) => file.changed);

  return new Map([
    ...changed.map((index) => [index, 'viewed'] as const),
    ...again.map(({ index }) => [index, 'cleared'] as const),
  ]);
};

const newerOf = ({ newer }: States) =>
  new Map(newer.map(({ index, differs }) => [index, differs ? 'outdated' : 'settled'] as const));

/** Keeps what the header of each file says about its version. */
export const fileStates = (initial: Viewed & States): FileStates => {
  let { waiting } = initial;
  let viewed: ReadonlySet<number> = new Set(initial.viewed);
  let since = sinceOf(initial);
  let newer = newerOf(initial);
  let updated = new Set(initial.updated);

  return {
    get viewed(): ReadonlySet<number> {
      return viewed;
    },
    isViewed: (index) => viewed.has(index),
    isWaiting: (index) => waiting.includes(index),
    isLast: (index) => waiting.at(-1) === index,
    of: (index) =>
      newer.get(index) ?? since.get(index) ?? (updated.has(index) ? 'updated' : undefined),
    mark: (next) => {
      since = sinceOf(next);
      viewed = new Set(next.viewed);
      ({ waiting } = next);
    },
    say: (next) => {
      newer = newerOf(next);
      updated = new Set(next.updated);
    },
  };
};
