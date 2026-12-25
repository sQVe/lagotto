import type { FileState } from './fileHeader.ts';

/** The files that changed after the reader viewed or cleared them. */
interface Since {
  readonly changed: readonly number[];
  readonly cleared: readonly { readonly index: number; readonly changed: boolean }[];
}

/** What decides the state of each file. */
export interface States {
  /** The files that are out of date, and whether each still differs from the base. */
  readonly newer: readonly { readonly index: number; readonly differs: boolean }[];
  /** The files that came with the last load. */
  readonly updated: readonly number[];
}

interface FileStates {
  readonly of: (index: number) => FileState | undefined;
  readonly mark: (next: Since) => void;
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
export const fileStates = (initial: Since & States): FileStates => {
  let since = sinceOf(initial);
  let newer = newerOf(initial);
  let updated = new Set(initial.updated);

  return {
    of: (index) =>
      newer.get(index) ?? since.get(index) ?? (updated.has(index) ? 'updated' : undefined),
    mark: (next) => {
      since = sinceOf(next);
    },
    say: (next) => {
      newer = newerOf(next);
      updated = new Set(next.updated);
    },
  };
};
