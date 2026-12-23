import { Buffer } from 'node:buffer';

import { Effect } from 'effect';

import { pager } from './pager.ts';
import type { PatchIndex } from './pages.ts';
import type { FoundLine } from './review.ts';

type Found = typeof FoundLine.Type;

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

/** Reads the diff of one file, a few whole lines at a time, and finds the lines that match. */
const lineFinder = (
  file: number,
  pattern: RegExp,
): ((text: string, room: number) => { readonly lines: Found[]; readonly count: number }) => {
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
    pattern.lastIndex = 0;

    const first = pattern.exec(content);

    if (!first) {
      return undefined;
    }

    let count = 1;

    while (count < room && pattern.test(content)) {
      count++;
    }

    const kind = kinds.get(marker) ?? 'unchanged';
    const excerpt = excerptOf(content, first.index, first[0].length);

    return { file, kind, line, places, count, excerpt };
  };

  const readLine = (line: string, room: number) => {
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

  return (text, room) => {
    const lines: Found[] = [];
    let count = 0;

    for (let start = 0; start < text.length && count < room;) {
      const found = text.indexOf('\n', start);
      const end = found === -1 ? text.length : found;
      const line = readLine(text.slice(start, end), room - count);

      if (line) {
        lines.push(line);
        count += line.count;
      }

      start = end + 1;
    }

    return { lines, count };
  };
};

/** Where the diff of a file is in the snapshot, which has it in one piece. */
const rangeOf = ({ first, pages }: PatchIndex['files'][number], slices: PatchIndex['slices']) => {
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
export const searchDiff = Effect.fn('searchDiff')(function* <E>(
  { files, slices }: PatchIndex,
  read: (into: Uint8Array, offset: number) => Effect.Effect<number, E>,
  search: {
    readonly pattern: RegExp;
    readonly files: readonly number[];
    readonly limit: number;
    readonly isCurrent: () => boolean;
  },
) {
  const lines: Found[] = [];
  let room = search.limit;

  const readCurrent = (part: Uint8Array, offset: number) =>
    Effect.filterOrElse(read(part, offset), search.isCurrent, () => Effect.interrupt);

  const readFile = Effect.fnUntraced(function* (index: number, start: number, end: number) {
    const find = lineFinder(index, search.pattern);
    let carried: Uint8Array[] = [];

    for (let offset = start; offset < end && room >= 0;) {
      const part = Buffer.alloc(Math.min(chunkSize, end - offset));
      const size = yield* readCurrent(part, offset);

      if (size === 0) {
        break;
      }

      offset += size;

      const whole = offset < end ? part.subarray(0, size).lastIndexOf(newline) + 1 : size;

      if (whole === 0) {
        carried.push(part.subarray(0, size));
      } else {
        const text = Buffer.concat([...carried, part.subarray(0, whole)]).toString();
        // One more than fits tells that there are more.
        const found = find(text, room + 1);

        carried = [part.subarray(whole, size)];
        lines.push(...found.lines);
        room -= found.count;
      }
    }
  });

  for (const index of search.files) {
    const file = files[index];

    if (file && room >= 0) {
      const { start, end } = rangeOf(file, slices);

      yield* readFile(index, start, end);
    }
  }

  const last = lines.at(-1);

  if (room < 0 && last) {
    const count = last.count - 1;
    const rest = count > 0 ? [{ ...last, count }] : [];

    lines.splice(-1, 1, ...rest);
  }

  return { lines, more: room < 0 };
});
