import { readGlob } from './pathGlob.ts';
import type { Letters } from './pathGlob.ts';

/** What patterns say about a path. */
export type Verdict = 'hidden' | 'shown';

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

const lettersOf = (name: string): Letters =>
  /[\uD800-\uDFFF]/.test(name) ? Array.from(name) : name;

/**
 * Tells what patterns say about a path, by the rules of .gitignore. The last one that matches
 * decides, but nothing comes back from a folder that is hidden.
 */
export const patternJudge = (
  patterns: readonly string[],
): ((path: string) => Verdict | undefined) => {
  const globs = patterns.flatMap((pattern) => readGlob(pattern) ?? []).toReversed();

  return (path) => {
    const parts = path.split('/').map(lettersOf);
    const matched = globs.map((glob) => glob.matches(parts));
    let verdict: Verdict | undefined;

    for (const depth of parts.keys()) {
      const isFolder = depth < parts.length - 1;

      const last = globs.find(({ onlyFolders }, glob) => {
        const isMeant = isFolder || !onlyFolders;

        return isMeant && matched[glob]?.[depth] === true;
      });

      if (last && !last.negated) {
        return 'hidden';
      }

      verdict = last ? 'shown' : verdict;
    }

    return verdict;
  };
};

/** Tells whether a path matches, by the rules of .gitignore. */
export const pathMatcher = (patterns: readonly string[]): ((path: string) => boolean) => {
  const judge = patternJudge(patterns);

  return (path) => judge(path) === 'hidden';
};

/** Writes patterns as one list, as a reader would type it. */
export const listPatterns = (patterns: readonly string[]): string =>
  patterns
    .map((pattern) => pattern.replaceAll(/\\.|,/gsu, (part) => (part === ',' ? '\\,' : part)))
    .join(', ');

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
