import type { FileEntry } from '../layout/reviewLayout.ts';
import { withoutWhitespace } from './quietDiff.ts';

/** Whether whitespace changes are hidden, and the files that show them all the same. */
export interface Whitespace {
  readonly hideWhitespace: boolean;
  readonly exposed: readonly number[];
}

/** The files of the review, each with or without its whitespace changes. */
export interface QuietFiles {
  /** The files with the diff that is drawn now. */
  readonly files: FileEntry[];
  /** A file with the diff that it should have. */
  readonly entryOf: (index: number) => FileEntry | undefined;
  readonly isHiding: (index: number) => boolean;
  /** What happens to the whitespace changes of a file, when it has any that can hide. */
  readonly stateOf: (index: number) => 'hidden' | 'shown' | undefined;
  /** Takes in another choice. Says whether it is one. */
  readonly choose: (next: Whitespace) => boolean;
}

export const quietFiles = (given: readonly FileEntry[], initial: Whitespace): QuietFiles => {
  let whitespace = initial;

  const isHiding = (index: number) =>
    whitespace.hideWhitespace && !whitespace.exposed.includes(index);

  const showing = (file: FileEntry, index: number) =>
    isHiding(index) ? withoutWhitespace(file) : file;

  const files = given.map(showing);

  return {
    files,
    entryOf(index): FileEntry | undefined {
      const file = given[index];

      return file && showing(file, index);
    },
    isHiding,
    stateOf(index): 'hidden' | 'shown' | undefined {
      if (!whitespace.hideWhitespace || !files[index]?.quiet) {
        return undefined;
      }

      return isHiding(index) ? 'hidden' : 'shown';
    },
    choose(next): boolean {
      const isAlike =
        next.hideWhitespace === whitespace.hideWhitespace && next.exposed === whitespace.exposed;

      whitespace = next;

      return !isAlike;
    },
  };
};
