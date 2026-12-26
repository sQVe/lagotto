import { Buffer } from 'node:buffer';
import { hash } from 'node:crypto';

export interface ChangedLines {
  /** A fingerprint of each removed and added line, in the order of the diff. */
  readonly lines: readonly string[];
  /** The number of each of those lines, below zero for a removed line. */
  readonly places: readonly number[];
  /** The number of the new line that each of them is, or that comes after a removed one. */
  readonly nexts?: readonly number[];
  /** A fingerprint of what the diff says without lines: a rename, a mode or other content. */
  readonly rest: string;
  /** Stands for all that the file holds now and its mode, unless Git does not say. */
  readonly content?: string;
  /** Whether nothing but lines changed, so that `rest` only holds the name. */
  readonly isPlain?: boolean;
  /** How many of the last lines only change in the diff without whitespace changes. */
  readonly extra?: number;
}

const newline = 10;
const removed = 45;
const added = 43;
const note = 92;
const hunk = 64;

/** 60 bits, so two different lines all but never share one. */
const length = 10;

export const fingerprint = (data: Buffer | string): string =>
  hash('sha256', data, 'base64url').slice(0, length);

const isChanged = (marker: number | undefined) => marker === removed || marker === added;

const section = 'diff --git ';
const range = /^@@ -(\d+)(?:,\d+)? \+(\d+)/u;
const newMode = /^(?:new mode|new file mode) (\d+)/u;
const contentIds = /^index [\da-f]+\.\.([\da-f]+)(?: (\d+))?/u;
const named = /^(?:(?:old|new|new file|deleted file) mode|(?:rename|copy) (?:from|to)) /u;

/** One fingerprint of everything that a file changes in the whole diff. */
export const printOf = ({ lines, rest, extra = 0 }: ChangedLines): string =>
  fingerprint([rest, ...lines.slice(0, lines.length - extra)].join(' '));

/**
 * Reads the diff of one file, a few whole lines at a time. Where the lines are and what surrounds them
 * does not count, so commits elsewhere in the file keep the fingerprints.
 */
export const changedLines = (): {
  readonly read: (part: Buffer) => void;
  readonly finish: () => ChangedLines;
} => {
  const lines: string[] = [];
  const places: number[] = [];
  const nexts: number[] = [];
  const rest: string[] = [];
  let old = 0;
  let next = 0;
  let content: string | undefined;
  let holds: string | undefined;
  let mode = '';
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
      // Invalid UTF-8 paths can share a mark key. Git's quoted header preserves the original bytes.
      rest.push(text);
    } else if (named.test(text)) {
      rest.push(text);
      mode = newMode.exec(text)?.[1] ?? mode;
    } else if (text.startsWith('index ')) {
      const [, id, sameMode = mode] = contentIds.exec(text) ?? [];

      content = text;
      holds = id === undefined ? undefined : sameMode + ' ' + id;
    }
  };

  const readHunk = (line: Buffer) => {
    const [, first = '0', second = '0'] = range.exec(line.toString('latin1')) ?? [];

    inHunk = true;
    content = undefined;
    old = Number(first);
    next = Number(second);
  };

  const countLine = (marker: number | undefined) => {
    if (marker !== added) {
      old++;
    }

    if (marker !== removed) {
      next++;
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
      readHunk(line);
    } else if (inHunk && isChanged(marker)) {
      open = line;
      const place = marker === removed ? -old : next;

      places.push(place);
      nexts.push(next);
      countLine(marker);
    } else if (!inHunk || marker === section.charCodeAt(0)) {
      inHunk = false;
      readHeader(line.toString('latin1'));
    } else {
      countLine(marker);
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

      return {
        lines,
        places,
        nexts,
        rest: fingerprint(rest.join('')),
        ...(holds === undefined ? {} : { content: fingerprint(holds) }),
        isPlain: rest.length === 1,
      };
    },
  };
};

/**
 * Adds the lines that only the diff without whitespace changes shows as changed. When code moves into
 * a block, that diff can add the last brace where the whole one finds it unchanged.
 */
export const withQuiet = (whole: ChangedLines, quiet: ChangedLines): ChangedLines => {
  const known = new Set(whole.places);

  const extra = Array.from(quiet.places.keys()).filter((index) => {
    const place = quiet.places[index];

    return place !== undefined && !known.has(place);
  });

  if (extra.length === 0) {
    return whole;
  }

  return {
    ...whole,
    lines: [...whole.lines, ...extra.map((index) => quiet.lines[index] ?? '')],
    places: [...whole.places, ...extra.map((index) => quiet.places[index] ?? 0)],
    nexts: [...(whole.nexts ?? []), ...extra.map((index) => quiet.nexts?.[index] ?? 0)],
    extra: extra.length,
  };
};
