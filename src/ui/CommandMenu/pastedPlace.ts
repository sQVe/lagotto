import type { LineRange } from '../../core/lineRanges.ts';

interface Place {
  /** What to look for among the files. */
  readonly path: string;
  readonly lines?: LineRange;
}

/**
 * What stands between code marks, which is how a copied place is written, and the old lines of a
 * deleted file after it. A path with such marks has more of them around it. The field joins lines,
 * so the marks around the code can come right after.
 */
const quoted =
  /^\s*(?<marks>`+)(?<name>.+?)(?<!`)\k<marks>(?:(?!`)|(?=`{3}))(?: \(old (?<old>\d[^\s,)]*)(?<notes>(?:[\s,][^)]*)?)\))?/u;

/** The largest line number that the page and the server both take. */
const lastLine = 2_147_483_647;

/**
 * A path and its lines, such as `src/a.ts:17-23`. After characters, as in `10:3-6` and `10:3-12.4`,
 * only a number before a dot is a line. The numbers can still be missing while the reader types.
 */
const withLines = /^(.+?):(\d*)(?:-(\d*)|:\d+-(\d+)\.\d+|:\d*(?:-\d*)?)?:?$/u;

/** Reads a path that may have line numbers, as editors, compilers and Y write it. */
export const readPlace = (query: string): Place => {
  const { name = query, old = '', notes = '' } = quoted.exec(query)?.groups ?? {};
  const isDeleted = notes.split(', ').includes('deleted');
  const text = isDeleted ? name.trim() + ':' + old : name.trim();
  const [, path, first, end, endAfterCharacters] = withLines.exec(text) ?? [];

  if (path === undefined) {
    return { path: text };
  }

  const from = Math.min(Number(first), lastLine);
  const to = Math.min(Number(end ?? endAfterCharacters ?? 0), lastLine);

  return from === 0 ? { path } : { path, lines: [from, Math.max(from, to)] };
};
