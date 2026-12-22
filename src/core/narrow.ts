interface Listed {
  readonly path: string;
  readonly from?: string;
  readonly group: string;
}

export interface Filter {
  readonly name: string;
  readonly kinds: readonly string[];
}

/**
 * The positions of the files that match, or null when the filter leaves nothing out. Every word has
 * to be somewhere in the path. A renamed file also matches by its old path.
 */
export const matchFiles = (files: readonly Listed[], { name, kinds }: Filter): number[] | null => {
  const words = name.toLowerCase().split(/\s+/u).filter(Boolean);

  if (words.length === 0 && kinds.length === 0) {
    return null;
  }

  const matches: number[] = [];

  for (const [index, { path, from, group }] of files.entries()) {
    const paths = [path, from ?? ''].map((value) => value.toLowerCase());
    const named = paths.some((value) => words.every((word) => value.includes(word)));

    const ofKind = kinds.length === 0 || kinds.includes(group);

    if (named && ofKind) {
      matches.push(index);
    }
  }

  return matches;
};
