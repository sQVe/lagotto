import { pathMatcher, patternsIn } from './pathPatterns.ts';

interface Listed {
  readonly path: string;
  readonly from?: string;
  readonly group: string;
}

export interface Filter {
  readonly name: string;
  readonly kinds: readonly string[];
  /** Lists of patterns. A file has to match the first, if it has any, and not the second. */
  readonly only?: string;
  readonly hide?: string;
  /** Files to leave out, whatever they are. */
  readonly without?: readonly number[];
  /** A file the reader went to, which shows even when only its name matches. */
  readonly pinned?: number | undefined;
}

/**
 * The positions in `order` of the files that match. Every word has to be somewhere in the path. A
 * renamed file also matches by its old path.
 */
export const matchFiles = (
  files: readonly Listed[],
  order: readonly number[],
  filter: Filter,
): readonly number[] => {
  const { name, kinds, only = '', hide = '', without = [], pinned } = filter;
  const words = name.toLowerCase().split(/\s+/u).filter(Boolean);

  const wanted = patternsIn(only).filter((pattern) => !pattern.startsWith('#'));
  const isWanted = pathMatcher(wanted);
  const isHidden = pathMatcher(patternsIn(hide));
  const left = new Set(without);

  const isKept = ({ path, group }: Listed, index: number) => {
    const isOfKind = kinds.length === 0 || kinds.includes(group);
    const isIncluded = wanted.length === 0 || isWanted(path);

    const isLeftOut = left.has(index) || isHidden(path);

    return isOfKind && isIncluded && !isLeftOut;
  };

  const matches = (file: Listed, index: number) => {
    const { path, from } = file;
    const paths = [path, from ?? ''].map((value) => value.toLowerCase());
    const named = paths.some((value) => words.every((word) => value.includes(word)));

    const shown = index === pinned || isKept(file, index);

    return named && shown;
  };

  return order.filter((index) => {
    const file = files[index];

    return file !== undefined && matches(file, index);
  });
};
