import { Schema } from 'effect';

import { countLines, holdsLine, LineRange, linesFrom, noLines } from '../lineRanges.ts';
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
  readonly changes: ChangedLines;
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
  only: Schema.optionalKey(Schema.Array(LineRange)),
}).check(
  Schema.makeFilter(({ lines, only = [] }) =>
    only.every(([from, to], place) => {
      const isInOrder = from > (only[place - 1]?.[1] ?? -1) && from <= to;

      return isInOrder && to < lines.length;
    }),
  ),
);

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

/** What another window saved from a later diff. Its marks have to stay. */
const newerThan = (
  file: ViewedFile | undefined,
  changes: ChangedLines,
  { opened, now }: Times,
): ViewedFile | undefined => {
  const time = file?.opened ?? 0;
  // The clock of the computer can go back. Nobody opened a review in the future.
  const isLater = time > opened && time <= now;

  return file && isLater && !isSame(file, changes) ? file : undefined;
};

const holdsPlace = (lines: Lines, place: number) =>
  place < 0 ? holdsLine(lines.old, -place) : holdsLine(lines.new, place);

const applyMark = (
  file: ViewedFile | undefined,
  { changes, viewed, lines, path, deleted }: NewMark,
  times: Times,
): ViewedFile | undefined => {
  if (!viewed && !lines) {
    return undefined;
  }

  const newer = newerThan(file, changes, times);
  const { lines: all, rest } = newer ?? changes;
  const source = carryOver(changes.lines, all);

  const after = viewedLines(file, all).map((was, index) => {
    const place = changes.places[source[index] ?? -1];

    if (place === undefined) {
      return was;
    }

    return !lines || holdsPlace(lines, place) ? viewed : was;
  });

  const indices = Array.from(after.keys()).filter((index) => after[index] === true);

  if (lines && indices.length === 0) {
    return undefined;
  }

  const opened = newer?.opened ?? times.opened;
  const whole = { path, deleted, lines: all, rest, opened };
  // Only somebody who saw all of the file knows what it changes besides lines.
  const wasWhole = newer !== undefined && newer.only === undefined;
  const isKnown = wasWhole || rest === changes.rest;

  return isKnown && indices.length === after.length
    ? whole
    : { ...whole, only: linesFrom([], indices).new };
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
