import type { Lines } from '../core/lineRanges.ts';

export interface Hiding {
  readonly review: {
    readonly files: readonly {
      readonly quiet?: { readonly shown: Lines; readonly all: Lines };
    }[];
  };
  readonly choices: { readonly hideWhitespace: boolean };
  /** The files that show their whitespace changes although the others hide them. */
  readonly exposed: readonly number[];
}

/** Whether a file is drawn without whitespace changes that it has. */
export const isQuiet = ({ review, choices, exposed }: Hiding, index: number): boolean =>
  choices.hideWhitespace && review.files[index]?.quiet !== undefined && !exposed.includes(index);
