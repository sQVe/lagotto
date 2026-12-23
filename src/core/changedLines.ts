import { Buffer } from 'node:buffer';
import { hash } from 'node:crypto';

/** What a file changes, short enough to keep and exact enough to recognize later. */
export interface ChangedLines {
  /** A fingerprint of each removed and added line, in the order of the diff. */
  readonly lines: readonly string[];
  /** A fingerprint of what the diff says without lines: a rename, a mode or other content. */
  readonly rest: string;
}

const newline = 10;
const removed = 45;
const added = 43;
const note = 92;
const hunk = 64;

/** 60 bits, so two different lines all but never share one. */
const length = 10;

const fingerprint = (data: Buffer | string) => hash('sha256', data, 'base64url').slice(0, length);

const isChanged = (marker: number | undefined) => marker === removed || marker === added;

const section = 'diff --git ';
const named = /^(?:(?:old|new|new file|deleted file) mode|(?:rename|copy) (?:from|to)) /u;

/**
 * Reads the diff of one file, a few whole lines at a time. Where the lines are and what surrounds them
 * does not count, so commits elsewhere in the file keep the fingerprints.
 */
export const changedLines = (): {
  readonly read: (part: Buffer) => void;
  readonly finish: () => ChangedLines;
} => {
  const lines: string[] = [];
  const rest: string[] = [];
  let content: string | undefined;
  let inHunk = false;
  let open: Buffer | undefined;

  const closeLine = () => {
    if (open) {
      lines.push(fingerprint(open));
      open = undefined;
    }
  };

  // Git names the content of a file by the whole of it, so it only counts where no lines show it.
  const closeSection = () => {
    if (content !== undefined) {
      rest.push(content);
      content = undefined;
    }
  };

  const readHeader = (text: string) => {
    if (text.startsWith(section)) {
      closeSection();
      // Two names can look the same once decoded.
      rest.push(text);
    } else if (named.test(text)) {
      rest.push(text);
    } else if (text.startsWith('index ')) {
      content = text;
    }
  };

  const readLine = (line: Buffer) => {
    const marker = line[0];

    // The note about a missing final newline belongs to the line above it.
    if (inHunk && marker === note) {
      open = open && Buffer.concat([open, line]);

      return;
    }

    closeLine();

    if (marker === hunk) {
      inHunk = true;
      content = undefined;
    } else if (inHunk && isChanged(marker)) {
      open = line;
    } else if (!inHunk || marker === section.charCodeAt(0)) {
      inHunk = false;
      // A name need not be UTF-8, and this keeps every byte apart.
      readHeader(line.toString('latin1'));
    }
  };

  return {
    read: (part) => {
      for (let start = 0; start < part.length;) {
        const found = part.indexOf(newline, start);
        const end = found === -1 ? part.length : found + 1;

        readLine(part.subarray(start, end));
        start = end;
      }
    },
    finish: () => {
      closeLine();
      closeSection();

      return { lines, rest: fingerprint(rest.join('')) };
    },
  };
};
