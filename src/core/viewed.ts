import { Schema } from 'effect';

import { countLines, everyLine, holdsLine, LineRanges, linesFrom, noLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import { carryOver } from './carryOver.ts';
import type { ChangedLines } from './changedLines.ts';
import { savedFormat } from './savedFormat.ts';

/** A file that Git no longer tracks can be back as a new one, so the path alone is not enough. */
export interface MarkedFile {
  readonly path: string;
  readonly deleted: boolean;
}

export type ViewedFile = ViewedFiles['files'][number];

/** Marks a file as viewed, or takes its mark away. */
export type NewMark = MarkedFile & {
  readonly viewed: boolean;
  /** Taking away the mark of a whole file does not need them. */
  readonly changes: ChangedLines | undefined;
  /** The lines it is about, when that is not the whole file. */
  readonly lines?: Lines | undefined;
};

/** When a review was opened, and when its marks are saved. */
interface Times {
  readonly opened: number;
  readonly now: number;
}

const WholeFile = Schema.Struct({
  path: Schema.String,
  deleted: Schema.Boolean,
  lines: Schema.Array(Schema.String),
  rest: Schema.String,
});

const WholeFiles = Schema.Struct({ files: Schema.Array(WholeFile) });

const PartFile = Schema.Struct({
  ...WholeFile.fields,
  /** When the review that these lines come from was opened. */
  opened: Schema.optionalKey(Schema.Finite),
  /** Which of the changed lines are viewed, counted from 0, when that is not all of them. */
  only: Schema.optionalKey(LineRanges),
}).check(Schema.makeFilter(({ lines, only }) => (only?.at(-1)?.[1] ?? -1) < lines.length));

/** The files a reviewer marked as viewed on one branch, each with what it changed at that time. */
const ViewedFiles = Schema.Struct({ files: Schema.Array(PartFile) });

export type ViewedFiles = typeof ViewedFiles.Type;

const version = 2;

export const viewedFormat = savedFormat<ViewedFiles>(
  version,
  new Map<number, Schema.Decoder<ViewedFiles>>([
    [version, ViewedFiles],
    [version - 1, WholeFiles],
  ]),
);

export const keyOf = ({ path, deleted }: MarkedFile): string => JSON.stringify([path, deleted]);

/** Whether each changed line of a diff was viewed. */
const viewedLines = (
  file: ViewedFile | undefined,
  lines: readonly string[],
): readonly boolean[] => {
  if (!file) {
    return lines.map(() => false);
  }

  const { only } = file;

  return carryOver(file.lines, lines).map((place) => {
    const wasViewed = only === undefined || holdsLine(only, place ?? -1);

    return place !== undefined && wasViewed;
  });
};

const isSame = (file: ViewedFile, now: ChangedLines) =>
  file.rest === now.rest &&
  file.lines.length === now.lines.length &&
  file.lines.every((line, index) => line === now.lines[index]);

/** The clock of the computer can go back. Nobody opened a review in the future. */
const latestOf = (file: ViewedFile | undefined, { opened, now }: Times) => {
  const time = file?.opened ?? 0;

  return time > opened && time <= now ? time : opened;
};

const holdsPlace = (lines: Lines, place: number) =>
  place < 0 ? holdsLine(lines.old, -place) : holdsLine(lines.new, place);

/** Which lines of a diff a mark is about. That diff can be newer than the one it was made on. */
const pickedIn = (
  all: readonly string[],
  { lines, places }: ChangedLines,
  picked: Lines = everyLine,
) =>
  carryOver(lines, all).map((from) => {
    const place = places[from ?? -1];

    return place !== undefined && holdsPlace(picked, place);
  });

/** A file with the lines of it that are viewed. Nothing is known about one without any. */
const partOf = (file: ViewedFile, viewed: readonly boolean[]): ViewedFile | undefined => {
  const indices = Array.from(viewed.keys()).filter((index) => viewed[index] === true);

  return indices.length > 0 ? { ...file, only: linesFrom([], indices).new } : undefined;
};

/** Only somebody who saw all of the file knows what it changes besides lines. */
const knowsRest = (newer: ViewedFile | undefined, changes: ChangedLines) =>
  newer?.only === undefined || newer.rest === changes.rest;

/** Taking away the mark of a whole file leaves nothing, except lines that a later window has. */
const isCleared = (newer: ViewedFile | undefined, viewed: boolean, picked: Lines | undefined) => {
  const isWhole = !viewed && !picked;

  return isWhole && (newer?.lines.length ?? 0) === 0;
};

const applyMark = (
  file: ViewedFile | undefined,
  { changes, viewed, lines: picked, path, deleted }: NewMark,
  times: Times,
): ViewedFile | undefined => {
  const opened = latestOf(file, times);
  // Another window can have marked lines of a later diff. Those have to stay.
  const newer = opened > times.opened ? file : undefined;

  if (!changes || isCleared(newer, viewed, picked)) {
    return undefined;
  }

  const { lines, rest } = newer ?? changes;
  const isPicked = pickedIn(lines, changes, picked);

  if (picked && !isPicked.includes(true)) {
    return file;
  }

  const before = viewedLines(file, lines);
  const after = before.map((was, index) => (isPicked[index] === true ? viewed : was));
  const isWhole = knowsRest(newer, changes) && !after.includes(false);
  const marked = { path, deleted, lines, rest, opened };

  // Until all is viewed, a change of something else still counts as one since it was.
  return isWhole ? marked : partOf({ ...marked, rest: file?.rest ?? rest }, after);
};

/** Changes what is known about some files. */
export const markViewed = (
  { files }: ViewedFiles,
  marks: readonly NewMark[],
  times: Times,
): ViewedFiles => {
  const known = new Map(files.map((file) => [keyOf(file), file]));

  for (const mark of marks) {
    const id = keyOf(mark);
    const file = applyMark(known.get(id), mark, times);

    known.delete(id);

    if (file) {
      known.set(id, file);
    }
  }

  return { files: [...known.values()] };
};

/** What is left of the marks of a file, now that it can have changed. */
export const readViewed = (
  file: ViewedFile,
  now: ChangedLines,
): {
  /** Whether all of it is viewed. */
  viewed: boolean;
  /** Whether it changed since. */
  changed: boolean;
  lines: Lines;
  /** How many changed lines are not viewed. */
  left: number;
} => {
  const same = isSame(file, now);

  if (same && file.only === undefined) {
    return { viewed: true, changed: false, lines: noLines, left: 0 };
  }

  const still = viewedLines(file, now.lines);
  const places = now.places.filter((_, index) => still[index] === true);
  const old = places.flatMap((place) => (place < 0 ? [-place] : []));
  const added = places.filter((place) => place > 0);
  const lines = linesFrom(old, added);

  return { viewed: false, changed: !same, lines, left: now.lines.length - countLines(lines) };
};
