import { Buffer } from 'node:buffer';

import { Effect } from 'effect';

import type { Quiet } from './pages.ts';
import { fillFrom } from './snapshot.ts';
import type { Readable, Snapshot } from './snapshot.ts';

export type Pages = Pick<Quiet, 'first' | 'pages'>;

const newline = 10;
const chunkSize = 65_536;
const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?/u;

/** The first lines of a hunk in both versions, or nothing for another line. */
export const startOfHunk = (
  line: string,
): { readonly left: number; readonly right: number } | undefined => {
  const match = hunk.exec(line);

  // An empty Git range names the line before the insertion point.
  return match
    ? {
        left: Number(match[1]) + Number(match[2] === '0'),
        right: Number(match[3]) + Number(match[4] === '0'),
      }
    : undefined;
};

/** Little enough that a narrow list still shows what is after it. */
const shortLead = 10;
const after = 160;

/** All that is before the text, unless the line is generated. The page needs it for the colors. */
export const wholeLead = 1000;

/** Some text of a line, between a little of what is before and after it. */
export const excerptOf = (
  text: string,
  start: number,
  size: number,
  before = shortLead,
): readonly [string, string, string] => {
  const lead = text.slice(0, start).trimStart();
  const shown = lead.length > before ? '…' + lead.slice(1 - before) : lead;
  const end = start + size;

  return [
    shown.toWellFormed(),
    text.slice(start, Math.min(end, start + after)).toWellFormed(),
    text.slice(end, end + after).toWellFormed(),
  ];
};

/** Where the diff of a file is in its patch, which has it in one piece. */
export const rangeOf = (
  { first, pages }: Pages,
  slices: Snapshot['slices'],
): { readonly start: number; readonly end: number } => {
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

/** Reads whole lines from a part of a file, until `take` wants no more or it is out of date. */
export const readWholeLines = Effect.fnUntraced(function* (
  file: Readable,
  { start, end }: { readonly start: number; readonly end: number },
  {
    isCurrent,
    take,
  }: {
    readonly isCurrent: () => boolean;
    readonly take: (text: string) => boolean;
  },
) {
  let wantsMore = true;
  let carried: Uint8Array[] = [];

  for (let offset = start; offset < end && wantsMore;) {
    const part = Buffer.alloc(Math.min(chunkSize, end - offset));

    const size = yield* Effect.filterOrElse(
      fillFrom(file, part, offset),
      isCurrent,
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

      wantsMore = take(text);
      carried = [part.subarray(whole, size)];
    }
  }
});
