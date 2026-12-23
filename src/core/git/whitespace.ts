import type { Buffer } from 'node:buffer';

/**
 * Files where whitespace only makes the code easier to read. In a type that is not here it can have a
 * meaning: as the indentation of Python and YAML, or between two words of a shell command or a CSS
 * selector. A drawing is compared as a picture.
 */
const plainName =
  /\.(?:[cm]?[jt]sx?|vue|svelte|astro|jsonc?|json5|html?|xml|c|h|cc|cpp|cxx|hh|hpp|hxx|m|mm|cs|java|kts?|groovy|gradle|swift|dart|go|rs|zig|d|php|pl|pm|rb|lua|r|jl|exs?|erl|cljs?|el|lisp|sql|graphql|gql|proto|sol|toml|tf|hcl)$/iu;

export const hidesWhitespace = (path: string): boolean => plainName.test(path);

const newline = 10;
const hunk = '@'.charCodeAt(0);
const removed = '-'.charCodeAt(0);
const added = '+'.charCodeAt(0);
const kept = ' '.charCodeAt(0);
const note = '\\'.charCodeAt(0);

/** What Git leaves out of a line when it ignores whitespace. */
const whitespace = /[ \t\r\n]+/gu;

/** Calls back for each line of a patch, with its line feed. */
export const eachLine = (patch: Buffer, read: (line: Buffer) => void): void => {
  for (let start = 0; start < patch.length;) {
    const found = patch.indexOf(newline, start);
    const end = found === -1 ? patch.length : found + 1;

    read(patch.subarray(start, end));
    start = end;
  }
};

const bare = (text: string) => text.replaceAll(whitespace, '');

/** Whether the patch of one file changes nothing but whitespace. An added blank line is more. */
export const isOnlyWhitespace = (patch: Buffer): boolean => {
  let old: string[] = [];
  let next: string[] = [];
  const found = { hunk: false, difference: false };

  const closeHunk = () => {
    const isAlike = old.length === next.length && old.every((text, line) => text === next[line]);

    found.difference ||= !isAlike;
    old = [];
    next = [];
  };

  eachLine(patch, (line) => {
    const marker = line[0];

    if (marker === hunk) {
      closeHunk();
      found.hunk = true;

      return;
    }

    if (!found.hunk) {
      return;
    }

    const text = bare(line.toString('latin1', 1));

    if (marker === removed || marker === kept) {
      old.push(text);
    }

    if (marker === added || marker === kept) {
      next.push(text);
    }
  });

  closeHunk();

  return found.hunk && !found.difference;
};

/** The lines that a patch removes and adds. The one without a final newline ends without it. */
const changedIn = function* (patch: Buffer) {
  let inHunk = false;
  let start = 0;

  while (start < patch.length) {
    const found = patch.indexOf(newline, start);
    const end = found === -1 ? patch.length : found + 1;
    const marker = patch[start];

    inHunk ||= marker === hunk;

    const isOld = marker === removed;
    const isChanged = isOld || marker === added;

    if (inHunk && isChanged) {
      // A note about a missing final newline belongs to the line above it.
      const last = patch[end] === note ? end - 1 : end;

      yield { isOld, text: patch.toString('latin1', start + 1, last) };
    }

    start = end;
  }
};

/** Stands for lines that differ only in whitespace. No line is like it. */
const various = '\n\n';

/** Whether the patch of one file removes a line and adds it with other whitespace. */
export const changesWhitespace = (patch: Buffer): boolean => {
  const old = new Map<string, string>();
  const next = new Map<string, string>();

  // Most files with such a line have one early on, so this can stop long before the end.
  for (const { isOld, text } of changedIn(patch)) {
    const [own, others] = isOld ? [old, next] : [next, old];
    const key = bare(text);

    if ((others.get(key) ?? text) !== text) {
      return true;
    }

    const isAlike = (own.get(key) ?? text) === text;
    const known = isAlike ? text : various;

    own.set(key, known);
  }

  return false;
};
