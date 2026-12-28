import type { Buffer } from 'node:buffer';

import { eachLine } from './whitespace.ts';

/** The lines of both versions of a file. */
export interface Versions {
  readonly old: readonly string[];
  readonly new: readonly string[];
}

/** The lines of a text, without what ends them. */
export const linesOf = (text: string): readonly string[] => {
  const lines = text.split('\n').map((line) => line.replace(/\r$/u, ''));

  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
};

/** Reads both versions from a patch that holds all of them. */
export const versionsIn = (patch: Buffer): Versions => {
  const old: string[] = [];
  const next: string[] = [];
  let inHunk = false;

  eachLine(patch, (bytes) => {
    const text = bytes.toString('utf8');
    const marker = text.charAt(0);
    const line = text.slice(1).replace(/\r?\n$/u, '');

    // A file that changed type has a second header, and no line in a hunk starts with a letter.
    if (marker === '@' || marker === 'd') {
      inHunk = marker === '@';
    }

    if (!inHunk) {
      return;
    }

    if (marker === '-' || marker === ' ') {
      old.push(line);
    }

    if (marker === '+' || marker === ' ') {
      next.push(line);
    }
  });

  return { old, new: next };
};
