import { Buffer } from 'node:buffer';

import { Effect } from 'effect';

import type { OpenedRange } from './oldFile.ts';
import { pager } from './pager.ts';
import type { Quiet } from './pages.ts';
import type { FoundLine } from './review.ts';
import { fillFrom } from './snapshot.ts';
import type { Readable, Snapshot } from './snapshot.ts';

type Found = typeof FoundLine.Type;

type Pages = Pick<Quiet, 'first' | 'pages'>;

/** Takes the next line of a text, and says what it found there. */
type ReadLine = (line: string, room: number) => Found | undefined;

const newline = 10;
const chunkSize = 65_536;
const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?/u;

const kinds = new Map([
  ['+', 'added'],
  ['-', 'removed'],
  [' ', 'unchanged'],
] as const);

const isContent = (marker: string): marker is '+' | '-' | ' ' =>
  marker === '+' || marker === '-' || marker === ' ';

/** Little enough that a narrow list still shows the match after it. */
const before = 10;
const after = 160;

/** A short piece of a line: the text before the match, the match and the text after it. */
const excerptOf = (text: string, start: number, size: number): Found['excerpt'] => {
  const lead = text.slice(0, start).trimStart();
  const shown = lead.length > before ? '…' + lead.slice(1 - before) : lead;
  const end = start + size;

  return [
    shown.toWellFormed(),
    text.slice(start, Math.min(end, start + after)).toWellFormed(),
    text.slice(end, end + after).toWellFormed(),
  ];
};

/** Finds the text in a line, as often as there is room for. */
const matchIn = (content: string, pattern: RegExp, room: number) => {
  pattern.lastIndex = 0;

  const first = pattern.exec(content);

  if (!first) {
    return undefined;
  }

  let count = 1;

  while (count < room && pattern.test(content)) {
    count++;
  }

  return { count, excerpt: excerptOf(content, first.index, first[0].length) };
};

/** Reads the diff of one file. */
const diffReader = (file: number, pattern: RegExp): ReadLine => {
  const layouts = [pager(2), pager(1)] as const;
  let inHunk = false;
  let left = 0;
  let right = 0;

  const begin = (line: string) => {
    const match = hunk.exec(line);

    if (!match) {
      return;
    }

    // An empty Git range names the line before the insertion point.
    left = Number(match[1]) + Number(match[2] === '0');
    right = Number(match[3]) + Number(match[4] === '0');

    for (const layout of layouts) {
      layout.hunk(left, right, !inHunk);
    }

    inHunk = true;
  };

  const readContent = (marker: '+' | '-' | ' ', content: string, room: number) => {
    const line = marker === '-' ? left : right;
    const places = [layouts[0].line(marker), layouts[1].line(marker)] as const;

    left += Number(marker !== '+');
    right += Number(marker !== '-');

    const found = matchIn(content, pattern, room);
    const kind = kinds.get(marker) ?? 'unchanged';

    return found && { file, kind, line, places, ...found };
  };

  return (line, room) => {
    const marker = line.charAt(0);

    if (marker === '@') {
      begin(line);
    } else if (marker === 'd' && line.startsWith('diff --git ')) {
      // A changed file type has two diffs.
      inHunk = false;

      for (const layout of layouts) {
        layout.open();
      }
    } else if (inHunk && marker === '\\') {
      for (const layout of layouts) {
        layout.note();
      }
    } else if (inHunk && isContent(marker)) {
      return readContent(marker, line.slice(1), room);
    }

    return undefined;
  };
};

/** Reads hidden code that the reader opened. */
const openedReader = (file: number, pattern: RegExp, { next }: OpenedRange): ReadLine => {
  let line = next;

  return (content, room) => {
    const found = matchIn(content, pattern, room);

    line++;

    return found && { file, kind: 'unchanged', line: line - 1, ...found };
  };
};

const countIn = (lines: readonly Found[]) => lines.reduce((total, { count }) => total + count, 0);

/** Reads whole lines of a text until there is no room for more matches. */
const readLines = (text: string, readLine: ReadLine, room: number) => {
  const lines: Found[] = [];
  let left = room;

  for (let start = 0; start < text.length && left > 0;) {
    const found = text.indexOf('\n', start);
    const end = found === -1 ? text.length : found;
    const line = readLine(text.slice(start, end), left);

    if (line) {
      lines.push(line);
      left -= line.count;
    }

    start = end + 1;
  }

  return lines;
};

/** Keeps the first matches. */
const cutTo = (lines: readonly Found[], limit: number) => {
  const kept: Found[] = [];
  let room = limit;

  for (const line of lines) {
    if (room <= 0) {
      break;
    }

    const count = Math.min(line.count, room);

    kept.push({ ...line, count });
    room -= count;
  }

  return kept;
};

const isAbove = ({ kind, line }: Found, { old, next }: OpenedRange) =>
  line < (kind === 'removed' ? old : next);

/** Where the diff of a file is in its patch, which has it in one piece. */
const rangeOf = ({ first, pages }: Pages, slices: Snapshot['slices']) => {
  let start = Infinity;
  let end = 0;

  for (const { spans } of slices.slice(first, first + pages.length)) {
    for (const { offset, size } of spans) {
      start = Math.min(start, offset);
      end = Math.max(end, offset + size);
    }
  }

  return { start, end };
};

/** Finds text in the given files, in their order. Stops at the limit, or once it is out of date. */
export const searchDiff = Effect.fn('searchDiff')(function* <E, R>(
  { slices, fileOf }: Snapshot,
  search: {
    readonly pattern: RegExp;
    readonly files: readonly number[];
    readonly limit: number;
    readonly isCurrent: () => boolean;
    /** The pages of a file as the reader sees them. */
    readonly drawn: (index: number) => Pages | undefined;
    /** The hidden code of a file that the reader opened, from top to bottom. */
    readonly opened: (
      index: number,
    ) => Effect.Effect<
      { readonly ranges: readonly OpenedRange[]; readonly copy: Readable } | undefined,
      E,
      R
    >;
  },
) {
  const lines: Found[] = [];
  let room = search.limit;

  const readPart = Effect.fnUntraced(function* (
    file: Readable,
    { start, end }: { readonly start: number; readonly end: number },
    readLine: ReadLine,
  ) {
    const found: Found[] = [];
    // One more than fits tells that there are more.
    let left = room + 1;
    let carried: Uint8Array[] = [];

    for (let offset = start; offset < end && left > 0;) {
      const part = Buffer.alloc(Math.min(chunkSize, end - offset));

      const size = yield* Effect.filterOrElse(
        fillFrom(file, part, offset),
        search.isCurrent,
        () => Effect.interrupt,
      );

      if (size === 0) {
        break;
      }

      offset += size;

      const whole = offset < end ? part.subarray(0, size).lastIndexOf(newline) + 1 : size;

      if (whole === 0) {
        carried.push(part.subarray(0, size));
      } else {
        const text = Buffer.concat([...carried, part.subarray(0, whole)]).toString();
        const more = readLines(text, readLine, left);

        carried = [part.subarray(whole, size)];
        found.push(...more);
        left -= countIn(more);
      }
    }

    return found;
  });

  const readFile = Effect.fnUntraced(function* (index: number, pages: Pages) {
    const { pattern } = search;
    const patch = fileOf(pages.first);
    const inDiff = yield* readPart(patch, rangeOf(pages, slices), diffReader(index, pattern));
    const opened = yield* search.opened(index);
    const found: Found[] = [];
    let above = 0;

    for (const range of opened?.ranges ?? []) {
      for (let line = inDiff[above]; line && isAbove(line, range); line = inDiff[above]) {
        found.push(line);
        above++;
      }

      if (opened && countIn(found) <= room) {
        found.push(...(yield* readPart(opened.copy, range, openedReader(index, pattern, range))));
      }
    }

    return [...found, ...inDiff.slice(above)];
  }, Effect.scoped);

  for (const index of search.files) {
    const pages = search.drawn(index);

    if (pages && room >= 0) {
      const found = yield* readFile(index, pages);

      lines.push(...found);
      room -= countIn(found);
    }
  }

  return { lines: cutTo(lines, search.limit), more: room < 0 };
});
