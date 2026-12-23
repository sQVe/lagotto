import { Schema, Struct } from 'effect';

import { everyLine, holdsLine, LineRanges, linesFrom, noLines } from '../lineRanges.ts';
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
  /** The changed lines that the reader sees, when whitespace changes are hidden. */
  readonly shown?: Lines | undefined;
};

/** When a review was opened, and when its marks are saved. */
interface Times {
  readonly opened: number;
  readonly now: number;
}

type DiffLines = Pick<ChangedLines, 'lines' | 'extra'>;

const WholeFile = Schema.Struct({
  path: Schema.String,
  deleted: Schema.Boolean,
  lines: Schema.Array(Schema.String),
  rest: Schema.String,
});

const WholeFiles = Schema.Struct({ files: Schema.Array(WholeFile) });

const partFields = {
  ...WholeFile.fields,
  /** When the review that these lines come from was opened. */
  opened: Schema.optionalKey(Schema.Finite),
  /** Which of the changed lines are viewed, counted from 0, when that is not all of them. */
  only: Schema.optionalKey(LineRanges),
};

const isInside = ({ lines, only }: { lines: readonly string[]; only?: Lines['new'] }) =>
  (only?.at(-1)?.[1] ?? -1) < lines.length;

const PartFile = Schema.Struct(partFields).check(Schema.makeFilter(isInside));

const PartFiles = Schema.Struct({ files: Schema.Array(PartFile) });

const QuietFile = Schema.Struct({
  ...partFields,
  /** How many of the last lines only change in the diff without whitespace changes. */
  extra: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
}).check(Schema.makeFilter((file) => isInside(file) && (file.extra ?? 0) <= file.lines.length));

/** The files a reviewer marked as viewed on one branch, each with what it changed at that time. */
const ViewedFiles = Schema.Struct({ files: Schema.Array(QuietFile) });

export type ViewedFiles = typeof ViewedFiles.Type;

const version = 3;

export const viewedFormat = savedFormat<ViewedFiles>(
  version,
  new Map<number, Schema.Decoder<ViewedFiles>>([
    [version, ViewedFiles],
    [version - 1, PartFiles],
    // Marks of this format can still count, and nothing in it means something else now.
    [1, WholeFiles],
  ]),
);

export const keyOf = ({ path, deleted }: MarkedFile): string => JSON.stringify([path, deleted]);

/** The lines that change in the whole diff, and the others. */
const splitLines = ({ lines, extra = 0 }: DiffLines) => {
  const size = lines.length - extra;

  return { own: lines.slice(0, size), others: lines.slice(size) };
};

/**
 * Finds each line of a later diff in an earlier one, or nothing when that is not certain. The lines
 * of each kind are only looked for among their own, because one kind can come without the other.
 */
const carryLines = (before: DiffLines, after: DiffLines): readonly (number | undefined)[] => {
  const from = splitLines(before);
  const to = splitLines(after);
  const others = carryOver(from.others, to.others);

  return [
    ...carryOver(from.own, to.own),
    ...others.map((place) => (place === undefined ? undefined : from.own.length + place)),
  ];
};

/** Whether the same lines change in the whole diff. */
const hasSameLines = (one: DiffLines, other: DiffLines) => {
  const { own } = splitLines(one);
  const { own: others } = splitLines(other);

  return own.length === others.length && own.every((line, index) => line === others[index]);
};

/** Whether each changed line of a diff was viewed. */
const viewedLines = (file: ViewedFile | undefined, diff: DiffLines): readonly boolean[] => {
  if (!file) {
    return diff.lines.map(() => false);
  }

  const { only, extra } = file;
  // A mark of an older format does not have the lines that only one diff shows.
  const isWhole = only === undefined && extra === undefined;

  if (isWhole && hasSameLines(file, diff)) {
    return diff.lines.map(() => true);
  }

  return carryLines(file, diff).map((place) => {
    const wasViewed = only === undefined || holdsLine(only, place ?? -1);

    return place !== undefined && wasViewed;
  });
};

const isSame = (file: ViewedFile, now: ChangedLines) =>
  file.rest === now.rest && hasSameLines(file, now);

/** The clock of the computer can go back. Nobody opened a review in the future. */
const latestOf = (file: ViewedFile | undefined, { opened, now }: Times) => {
  const time = file?.opened ?? 0;

  return time > opened && time <= now ? time : opened;
};

const holdsPlace = (lines: Lines, place: number) =>
  place < 0 ? holdsLine(lines.old, -place) : holdsLine(lines.new, place);

/** Which lines of a diff a mark is about. That diff can be newer than the one it was made on. */
const pickedIn = (all: DiffLines, changes: ChangedLines, picked: Lines = everyLine) =>
  carryLines(changes, all).map((from) => {
    const place = changes.places[from ?? -1];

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

/** Whether every line that changes in the whole diff is viewed. */
const isRead = (viewed: readonly boolean[], { lines, extra = 0 }: DiffLines) =>
  !viewed.slice(0, lines.length - extra).includes(false);

/** Whether everything that a reader has to view is viewed. */
const isFinished = (
  viewed: readonly boolean[],
  { changes, shown }: { changes: ChangedLines; shown?: Lines | undefined },
  newer: ViewedFile | undefined,
) => {
  if (!shown) {
    return isRead(viewed, newer ?? changes);
  }

  // What a window hides is known for its own diff only.
  const isHidden = (index: number) => !newer && !holdsPlace(shown, changes.places[index] ?? 0);

  return viewed.every((is, index) => is || isHidden(index));
};

const applyMark = (
  file: ViewedFile | undefined,
  { changes, viewed, lines: picked, shown, path, deleted }: NewMark,
  times: Times,
): ViewedFile | undefined => {
  const opened = latestOf(file, times);
  // Another window can have marked lines of a later diff. Those have to stay.
  const newer = opened > times.opened ? file : undefined;

  if (!changes || isCleared(newer, viewed, picked)) {
    return undefined;
  }

  const { rest, ...diff } = Struct.pick(newer ?? changes, ['rest', 'lines', 'extra']);
  const isPicked = pickedIn(diff, changes, picked);

  if (picked && !isPicked.includes(true)) {
    return file;
  }

  const before = viewedLines(file, diff);
  const after = before.map((was, index) => (isPicked[index] === true ? viewed : was));

  const isDone = viewed && isFinished(after, { changes, shown }, newer);
  const marked = { path, deleted, ...diff, rest, opened };

  // Until all is viewed, a change of something else still counts as one since it was.
  return isDone && knowsRest(newer, changes)
    ? marked
    : partOf({ ...marked, rest: file?.rest ?? rest }, after);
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

const byNumber = (one: number, other: number) => one - other;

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
  /** How many changed lines of the whole diff are not viewed. */
  left: number;
} => {
  const same = isSame(file, now);

  if (same && file.only === undefined) {
    return { viewed: true, changed: false, lines: noLines, left: 0 };
  }

  const still = viewedLines(file, now);
  // Lines that only one diff shows come after all others.
  const places = now.places.filter((_, index) => still[index] === true).toSorted(byNumber);
  const old = places.flatMap((place) => (place < 0 ? [-place] : [])).toReversed();
  const added = places.filter((place) => place > 0);
  const lines = linesFrom(old, added);

  const { own } = splitLines(now);
  const left = own.filter((_, index) => still[index] !== true).length;

  return { viewed: false, changed: !same, lines, left };
};
