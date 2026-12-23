interface Listed {
  readonly path: string;
  readonly from?: string;
  readonly group: string;
}

export interface Filter {
  readonly name: string;
  readonly kinds: readonly string[];
  /** A file the reader went to, which shows even when its kind does not match. */
  readonly pinned?: number | undefined;
}

export const isFiltering = ({ name, kinds }: Filter): boolean =>
  name.trim() !== '' || kinds.length > 0;

/**
 * The positions in `order` of the files that match. Every word has to be somewhere in the path. A
 * renamed file also matches by its old path.
 */
export const matchFiles = (
  files: readonly Listed[],
  order: readonly number[],
  filter: Filter,
): readonly number[] => {
  if (!isFiltering(filter)) {
    return order;
  }

  const { name, kinds, pinned } = filter;
  const words = name.toLowerCase().split(/\s+/u).filter(Boolean);

  const matches = ({ path, from, group }: Listed, index: number) => {
    const paths = [path, from ?? ''].map((value) => value.toLowerCase());
    const named = paths.some((value) => words.every((word) => value.includes(word)));

    const ofKind = kinds.length === 0 || kinds.includes(group) || index === pinned;

    return named && ofKind;
  };

  return order.filter((index) => {
    const file = files[index];

    return file !== undefined && matches(file, index);
  });
};
