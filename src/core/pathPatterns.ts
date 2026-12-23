import ignore from 'ignore';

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

/** The patterns in a list with commas between. `\,` is a comma in a pattern. */
export const patternsIn = (list: string): readonly string[] =>
  (list.match(listed) ?? []).map(trimPattern).filter(Boolean);

/** Tells whether a path matches, by the rules of .gitignore. */
export const pathMatcher = (patterns: readonly string[]): ((path: string) => boolean) => {
  const rules = ignore({ ignorecase: false }).add(patterns);

  return (path) => rules.ignores(path);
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
