import { readGlob } from './pathGlob.ts';

/** Trims a pattern. A space at the end counts when it is escaped, as in Git. */
const trimPattern = (text: string) => {
  const started = text.trimStart();
  const trimmed = started.trimEnd();
  const isEscaped = /(?<!\\)(?:\\\\)*\\$/u.test(trimmed);

  if (!isEscaped) {
    return trimmed;
  }

  // Nothing after the backslash leaves a pattern that matches nothing.
  return started === trimmed ? '' : started.slice(0, trimmed.length + 1);
};

const listed = /(?:\\.|[^,])+/gsu;

export const trimPatterns = (patterns: readonly string[]): readonly string[] =>
  patterns.map(trimPattern).filter(Boolean);

/** The patterns in a list with commas between. `\,` is a comma in a pattern. */
export const patternsIn = (list: string): readonly string[] =>
  trimPatterns(list.match(listed) ?? []);

/**
 * Finds which pattern hides a path, by the rules of .gitignore. The last one that matches decides,
 * but nothing comes back from a folder that is hidden.
 */
export const patternFinder = (
  patterns: readonly string[],
): ((path: string) => number | undefined) => {
  const globs = patterns
    .flatMap((pattern, index) => {
      const glob = readGlob(pattern);

      return glob ? [{ ...glob, index }] : [];
    })
    .toReversed();

  return (path) => {
    const parts = path.split('/');
    const matched = globs.map((glob) => glob.matches(parts));

    for (const depth of parts.keys()) {
      const isFolder = depth < parts.length - 1;

      const last = globs.find(({ onlyFolders }, glob) => {
        const isMeant = isFolder || !onlyFolders;

        return isMeant && matched[glob]?.[depth] === true;
      });

      if (last && !last.negated) {
        return last.index;
      }
    }

    return undefined;
  };
};

/** Tells whether a path matches, by the rules of .gitignore. */
export const pathMatcher = (patterns: readonly string[]): ((path: string) => boolean) => {
  const find = patternFinder(patterns);

  return (path) => find(path) !== undefined;
};

const escape = (text: string) =>
  text.replaceAll(/[\\*?[,]/gu, String.raw`\$&`).replaceAll(/^[\s#!]|\s$/gu, String.raw`\$&`);

/** The pattern for one path. A folder ends in a slash. */
export const patternFor = (path: string): string => {
  const isRooted = path.slice(0, -1).includes('/');

  return (isRooted ? '' : '/') + escape(path);
};

/** The pattern for files whose names end like this one, if it has an ending. */
export const patternForEnding = (path: string): string | undefined => {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const start = name.indexOf('.', 1);

  return start === -1 ? undefined : '*' + escape(name.slice(start));
};

/** Puts a pattern at the end of a list, where it wins over the ones before it. */
export const addPattern = (list: string, pattern: string): string => {
  const others = patternsIn(list).filter((other) => other !== pattern);

  return [...others, pattern].join(', ');
};
