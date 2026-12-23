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

const WholeFile = Schema.Struct({
  path: Schema.String,
  deleted: Schema.Boolean,
  lines: Schema.Array(Schema.String),
  rest: Schema.String,
});

const WholeFiles = Schema.Struct({ files: Schema.Array(WholeFile) });

/** The files a reviewer marked as viewed on one branch, each with what it changed at that time. */
const ViewedFiles = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({
      ...WholeFile.fields,
      /** Which of the changed lines are viewed, counted from 0, when that is not all of them. */
      only: Schema.optionalKey(Schema.Array(LineRange)),
    }),
  ),
});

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

/** Whether each line that a file changes now was viewed. */
const viewedLines = (file: ViewedFile | undefined, now: ChangedLines): readonly boolean[] => {
  if (!file) {
    return now.lines.map(() => false);
  }

  const { only } = file;

  return carryOver(file.lines, now.lines).map((place) => {
    const wasViewed = only === undefined || holdsLine(only, place ?? -1);

    return place !== undefined && wasViewed;
  });
};

const markLines = (
  file: ViewedFile | undefined,
  { changes, viewed, lines, path, deleted }: NewMark & { readonly lines: Lines },
): ViewedFile | undefined => {
  const before = viewedLines(file, changes);

  const after = changes.places.map((place, index) => {
    const picked = place < 0 ? holdsLine(lines.old, -place) : holdsLine(lines.new, place);

    return picked ? viewed : before[index] === true;
  });

  const indices = Array.from(after.keys()).filter((index) => after[index] === true);
  const whole = { path, deleted, lines: changes.lines, rest: changes.rest };

  if (indices.length === 0) {
    return undefined;
  }

  return indices.length === after.length ? whole : { ...whole, only: linesFrom([], indices).new };
};

const applyMark = (file: ViewedFile | undefined, mark: NewMark): ViewedFile | undefined => {
  const { lines, viewed, changes, path, deleted } = mark;

  if (lines) {
    return markLines(file, { ...mark, lines });
  }

  return viewed ? { path, deleted, lines: changes.lines, rest: changes.rest } : undefined;
};

/** Changes what is known about some files. */
export const markViewed = ({ files }: ViewedFiles, marks: readonly NewMark[]): ViewedFiles => {
  const known = new Map(files.map((file) => [keyOf(file), file]));

  for (const mark of marks) {
    const id = keyOf(mark);
    const file = applyMark(known.get(id), mark);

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
  const same =
    file.rest === now.rest &&
    file.lines.length === now.lines.length &&
    file.lines.every((line, index) => line === now.lines[index]);

  if (same && file.only === undefined) {
    return { viewed: true, changed: false, lines: noLines, left: 0 };
  }

  const still = viewedLines(file, now);
  const places = now.places.filter((_, index) => still[index] === true);
  const old = places.flatMap((place) => (place < 0 ? [-place] : []));
  const added = places.filter((place) => place > 0);
  const lines = linesFrom(old, added);

  return { viewed: false, changed: !same, lines, left: now.lines.length - countLines(lines) };
};
