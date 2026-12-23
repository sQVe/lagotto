import { Buffer } from 'node:buffer';

import type { LineRange } from '../lineRanges.ts';

/** A part of a file that Git named in the diff, such as a function, and where that part starts. */
interface Heading {
  readonly gap: number;
  readonly line: number;
  readonly text: string;
}

/** What Git wrote above a hunk that starts at an old line. */
export interface WrittenHeading {
  readonly before: number;
  readonly bytes: string;
}

export interface OldFile {
  /** Where each line starts, and where the last one ends. */
  readonly starts: readonly number[];
  readonly headings: readonly Heading[];
  /** The headings of the diff without whitespace changes, when the file has one. */
  readonly quietHeadings?: readonly Heading[] | undefined;
}

/** A version of a file: where its lines start, and whether it is the new one. */
interface Version {
  readonly starts: readonly number[];
  readonly isNew: boolean;
}

/** Hidden lines that the reader opened, from an old and a new line on, and where their bytes are. */
export interface OpenedRange {
  readonly old: number;
  readonly next: number;
  readonly start: number;
  readonly end: number;
}

type Gap = readonly [old: number, next: number, lines?: number];

const newline = 10;

/** Git cuts a heading after this many bytes. */
const longest = 80;

/** How much of a line can hold a heading, with room for spaces before it. */
const longestStart = 4096;

/** The bytes of a line as Git writes them in a heading. */
const headingOf = (line: string) => line.trimStart().slice(0, longest).trimEnd();

/** A heading without the start of the block it opens, or the half of a character that Git cut. */
const readable = (bytes: string) =>
  Buffer.from(bytes, 'latin1')
    .toString('utf8')
    .replace(/\uFFFD+$/u, '')
    .replace(/\s*(?:=>\s*)?\{?$/u, '');

/**
 * Finds the lines of a file, and the line of each heading. Git only gives the text of a heading, and
 * takes the last line above the hunk that has it.
 */
export const indexOldFile = (
  written: readonly WrittenHeading[],
): { readonly push: (chunk: Uint8Array) => void; readonly finish: () => OldFile } => {
  const starts = [0];
  const names = written.map(({ bytes }) => headingOf(bytes));
  const wanted = new Set(names);
  /** The last line so far with each heading. */
  const lastLines = new Map<string, number>();
  const headings: Heading[] = [];
  const fragments: Buffer[] = [];
  let kept = 0;
  let position = 0;
  let next = 0;

  wanted.delete('');

  const noteHeadings = (line: number) => {
    for (let heading = written[next]; heading && heading.before <= line; heading = written[next]) {
      const found = lastLines.get(headingOf(heading.bytes));

      if (found !== undefined) {
        headings.push({ gap: next, line: found, text: readable(heading.bytes) });
      }

      next++;
    }
  };

  /** Keeps the start of a line, while a heading is still to be found. */
  const keep = (part: Buffer) => {
    if (wanted.size > 0 && next < written.length && kept < longestStart) {
      fragments.push(part.subarray(0, longestStart - kept));
      kept += part.length;
    }
  };

  const readLine = (end: Buffer) => {
    const line = starts.length;

    noteHeadings(line);

    keep(end);

    if (fragments.length > 0) {
      const start = Buffer.concat(fragments).toString('latin1');
      const text = headingOf(start);

      if (wanted.has(text)) {
        lastLines.set(text, line);
      }
    }

    fragments.length = 0;
    kept = 0;
    starts.push(position);
  };

  return {
    push: (chunk) => {
      const data = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
      const before = position;
      let offset = 0;

      for (let end = data.indexOf(newline); end >= 0; end = data.indexOf(newline, offset)) {
        position = before + end + 1;
        readLine(data.subarray(offset, end + 1));
        offset = end + 1;
      }

      position = before + data.length;

      keep(data.subarray(offset));
    },
    finish: () => {
      if (position > (starts.at(-1) ?? 0)) {
        readLine(Buffer.alloc(0));
      }

      noteHeadings(Infinity);

      return { starts, headings };
    },
  };
};

/** Writes unchanged lines as a page of a diff. */
export const contextPage = (
  text: string,
  { old, next, lines }: { old: number; next: number; lines: number },
): string => {
  const rows = text.endsWith('\n') ? text.slice(0, -1) : text;
  const body = rows.split('\n').map((row) => ' ' + row + '\n');

  return `@@ -${old},${lines} +${next},${lines} @@\n` + body.join('');
};

/** The part of a gap that some new lines cover. */
const partIn = ({ starts, isNew }: Version, gap: Gap, [from, to]: LineRange): OpenedRange => {
  const [old, next] = gap;
  const first = isNew ? next : old;
  const lines = gap[2] ?? starts.length - first;
  const above = Math.max(from - next, 0);
  const below = Math.min(to - next + 1, lines);

  return {
    old: old + above,
    next: next + above,
    start: starts[first + above - 1] ?? 0,
    end: starts[first + below - 1] ?? 0,
  };
};

/** Finds the new lines among those asked for that the diff hides. It has the others itself. */
export const openedIn = (
  file: Version,
  gaps: readonly Gap[],
  asked: readonly LineRange[],
): readonly OpenedRange[] => {
  const ranges: OpenedRange[] = [];
  let place = 0;

  for (const [index, gap] of gaps.entries()) {
    const end = gaps[index + 1]?.[1] ?? Infinity;

    for (let range = asked[place]; range && range[0] < end; range = asked[place]) {
      const part = partIn(file, gap, range);

      if (part.start < part.end) {
        ranges.push(part);
      }

      // The range can go on in the next gap.
      if (range[1] >= end) {
        break;
      }

      place++;
    }
  }

  return ranges;
};
