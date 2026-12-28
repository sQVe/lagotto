import { Schema, Struct } from 'effect';

import type { ChangedLines } from '../changedLines.ts';
import { everyLine, holdsLine, LineRanges, linesFrom, noLines } from '../lineRanges.ts';
import type { Lines } from '../lineRanges.ts';
import { savedFormat } from '../savedFile/format.ts';
import { carryOver } from './carryOver.ts';
import { ClearedFile, clearFiles, keyOf, placeFiles, QueuedFile, requeue } from './queue.ts';
import type { MarkedFile, PlacedFile, RenamedFile } from './queue.ts';
import { SeenLines, updateSeen, viewedIn } from './seenLines.ts';

export type ViewedFile = ViewedFiles['files'][number];

export type NewMark = MarkedFile & {
  readonly viewed: boolean;
  /** Taking away the mark of a whole file does not need them. */
  readonly changes: ChangedLines | undefined;
  /** The lines it is about, when that is not the whole file. */
  readonly lines?: Lines | undefined;
  /** The changed lines that the reader sees, when whitespace changes are hidden. */
  readonly shown?: Lines | undefined;
};

interface Times {
  readonly opened: number;
  readonly now: number;
}

type DiffLines = Pick<ChangedLines, 'lines' | 'extra'>;

const byNumber = (one: number, other: number) => one - other;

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

const quietFields = {
  ...partFields,
  /** How many of the last lines only change in the diff without whitespace changes. */
  extra: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
};

const holdsExtra = (file: Parameters<typeof isInside>[0] & { extra?: number }) =>
  isInside(file) && (file.extra ?? 0) <= file.lines.length;

const QuietFile = Schema.Struct(quietFields).check(Schema.makeFilter(holdsExtra));

const QuietFiles = Schema.Struct({ files: Schema.Array(QuietFile) });

const queueableFields = {
  ...quietFields,
  /** Whether the reader took it out of the queue after it changed, so that it does not come back. */
  putBack: Schema.optionalKey(Schema.Literal(true)),
};

const QueueableFile = Schema.Struct(queueableFields).check(Schema.makeFilter(holdsExtra));

const QueuedFiles = Schema.Struct({
  files: Schema.Array(QueueableFile),
  /** The files to review, in order. */
  queue: Schema.optionalKey(Schema.Array(QueuedFile)),
});

const clearedBefore = Struct.omit(ClearedFile.fields, ['content']);

const ClearedFiles = Schema.Struct({
  ...QueuedFiles.fields,
  cleared: Schema.optionalKey(Schema.Array(Schema.Struct(clearedBefore))),
});

const KnownFile = Schema.Struct({
  ...queueableFields,
  read: Schema.optionalKey(SeenLines),
}).check(Schema.makeFilter(holdsExtra));

const KnownFiles = Schema.Struct({
  files: Schema.Array(KnownFile),
  queue: QueuedFiles.fields.queue,
  /** The files that were cleared without reading them. One that is viewed as well counts as viewed. */
  cleared: Schema.optionalKey(Schema.Array(ClearedFile)),
});

/** The branch that the reader chose to compare with. */
export const ChosenBase = Schema.Struct({
  name: Schema.String,
  /** The commit last compared with, which the branch itself can have lost since. */
  commit: Schema.String.check(Schema.isPattern(/^[\da-f]{40,64}$/u)),
  /** Whether the reader went back to the default branch, but may want this one again. */
  isOff: Schema.optionalKey(Schema.Literal(true)),
});

export type ChosenBase = typeof ChosenBase.Type;

const ViewedFiles = Schema.Struct({
  ...KnownFiles.fields,
  base: Schema.optionalKey(ChosenBase),
});

export type ViewedFiles = typeof ViewedFiles.Type;

const version = 7;
const beforeQueue = 3;

export const viewedFormat = savedFormat<ViewedFiles>(
  version,
  new Map<number, Schema.Decoder<ViewedFiles>>([
    [version, ViewedFiles],
    [version - 1, KnownFiles],
    // Marks of these formats can still count, and nothing in them means something else now.
    [version - 2, ClearedFiles],
    [beforeQueue + 1, QueuedFiles],
    [beforeQueue, QuietFiles],
    [2, PartFiles],
    [1, WholeFiles],
  ]),
);

/** The lines that change in the whole diff, and the others. */
const splitLines = ({ lines, extra = 0 }: DiffLines) => {
  const size = lines.length - extra;

  return { own: lines.slice(0, size), others: lines.slice(size) };
};

/**
 * Finds each line of a later diff in an earlier one, or nothing when that is not certain. The lines
 * of each kind are only looked for among their own, because one kind can come without the other.
 */
export const carryLines = (
  before: DiffLines,
  after: DiffLines,
): readonly (number | undefined)[] => {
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

/** What the reader viewed in the version that the file has now, when that is known. */
const readIn = (file: ViewedFile | undefined, { content }: { readonly content?: string }) =>
  content !== undefined && file?.read?.content === content ? file.read : undefined;

const viewedLines = (
  file: ViewedFile | undefined,
  diff: DiffLines,
  now: ChangedLines,
): readonly boolean[] => {
  if (!file) {
    return diff.lines.map(() => false);
  }

  const read = readIn(file, now);

  if (read) {
    return viewedIn(read, now);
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

/** Whether the diff has a rename, a mode or a picture that the reader did not see. */
const hasUnseenRest = (file: ViewedFile, now: ChangedLines) =>
  file.rest !== now.rest && now.isPlain !== true;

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

/**
 * A file with the lines of it that are viewed. Nothing is known about one without any, unless another
 * base shows some.
 */
const partOf = (file: ViewedFile, viewed: readonly boolean[]): ViewedFile | undefined => {
  const indices = Array.from(viewed.keys()).filter((index) => viewed[index] === true);

  const { added = [], removed = [], unchanged = [] } = file.read ?? {};
  const isKnown = [indices, added, removed, unchanged].some(({ length }) => length > 0);

  return isKnown ? { ...file, only: linesFrom([], indices).new } : undefined;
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

/** Another window can have marked lines of a later version. Those have to stay. */
const laterVersion = (file: ViewedFile | undefined, changes: ChangedLines | undefined) =>
  changes && readIn(file, changes) ? undefined : file;

/** The lines that are viewed in the version of the file, against any base. */
const seenBy = (
  file: ViewedFile | undefined,
  changes: ChangedLines,
  lines: Parameters<typeof updateSeen>[2],
): Pick<ViewedFile, 'read'> => {
  const read = updateSeen(readIn(file, changes), changes, lines);

  return read ? { read } : {};
};

/** What an older window adds is not known by its place in the later version, so that costs the rest. */
const keepSeen = (
  { read }: ViewedFile,
  before: readonly boolean[],
  after: readonly boolean[],
): Pick<ViewedFile, 'read'> => {
  const isUnchanged = after.every((is, index) => is === before[index]);

  return read && isUnchanged ? { read } : {};
};

/** What finishes a file covers the lines that the window hides too. */
const readAll = (after: readonly boolean[], isDone: boolean) => after.map((is) => is || isDone);

const applyMark = (
  file: ViewedFile | undefined,
  { changes, viewed, lines: picked, shown, path, deleted }: NewMark,
  times: Times,
): ViewedFile | undefined => {
  const opened = latestOf(file, times);
  const newer = opened > times.opened ? laterVersion(file, changes) : undefined;

  if (!changes || isCleared(newer, viewed, picked)) {
    return undefined;
  }

  const latest = newer ?? changes;
  const diff = Struct.pick(latest, ['lines', 'extra']);
  const { rest } = latest;
  const isPicked = pickedIn(diff, changes, picked);

  if (picked && !isPicked.includes(true)) {
    return file;
  }

  const before = viewedLines(file, diff, changes);
  const after = before.map((was, index) => (isPicked[index] === true ? viewed : was));

  const isFinishing = viewed && isFinished(after, { changes, shown }, newer);
  const isDone = isFinishing && knowsRest(newer, changes);

  const marking = {
    viewed: readAll(after, isDone),
    // With whitespace changes hidden, every line that the mark is about is on screen as changed.
    shown: readAll(isPicked, isDone).map((is) => is && shown !== undefined),
  };

  const read = newer ? keepSeen(newer, before, after) : seenBy(file, changes, marking);

  const marked = { path, deleted, ...diff, opened, ...read };
  const { rest: first } = file ?? latest;

  // Keep what the first mark saw until completion, so later renames and mode changes stay visible.
  return isDone ? { ...marked, rest } : partOf({ ...marked, rest: first }, after);
};

const isComplete = (file: ViewedFile | undefined): file is ViewedFile =>
  file !== undefined && file.only === undefined;

/** What a mark says about the version that it was made on, against any base. */
const readCompared = (file: ViewedFile, now: ChangedLines, still: readonly boolean[]) => {
  const isAllRead = isRead(still, now);
  const isUnseen = hasUnseenRest(file, now);

  // A reader who finished the file took in all of it. Otherwise a line or a mode was left out.
  const isTakenIn = isComplete(file)
    ? isAllRead && !isUnseen
    : now.isPlain === true && !still.includes(false);

  return { viewed: isTakenIn, changed: isAllRead && isUnseen };
};

export const readViewed = (
  file: ViewedFile,
  now: ChangedLines,
): {
  viewed: boolean;
  changed: boolean;
  /** Whether it changed after all of it was viewed. */
  returned: boolean;
  lines: Lines;
  /** How many changed lines of the whole diff are not viewed. */
  left: number;
} => {
  const same = isSame(file, now);
  const still = viewedLines(file, now, now);
  const { own } = splitLines(now);
  const left = own.filter((_, index) => still[index] !== true).length;

  // When the file is as it was, only what it is compared with can have changed.
  const isKnown = readIn(file, now) !== undefined;

  const { viewed, changed } = isKnown
    ? readCompared(file, now, still)
    : { viewed: same && isComplete(file), changed: !same };

  const returned = changed && isComplete(file) && file.putBack !== true;

  if (viewed) {
    return { viewed, changed: false, returned: false, lines: noLines, left: 0 };
  }

  // Lines that only one diff shows come after all others.
  const places = now.places.filter((_, index) => still[index] === true).toSorted(byNumber);
  const old = places.flatMap((place) => (place < 0 ? [-place] : [])).toReversed();
  const added = places.filter((place) => place > 0);
  const lines = linesFrom(old, added);

  return { viewed: false, changed, returned, lines, left };
};

/** Leaves out the lists without any files. */
const savedOf = ({ files, queue = [], cleared = [], base }: ViewedFiles): ViewedFiles => ({
  ...(base ? { base } : {}),
  files,
  ...(queue.length > 0 ? { queue } : {}),
  ...(cleared.length > 0 ? { cleared } : {}),
});

/** Whether the file changed since all of it was viewed, which only the mark that goes now can tell. */
const isReturnedBy = ({ changes }: NewMark, before: ViewedFile | undefined) => {
  if (before && changes) {
    return readViewed(before, changes).returned;
  }

  return isComplete(before) && before.putBack !== true;
};

/** Taking away the mark of a whole file starts it over, so that file does not wait. */
const isStartedBy = (mark: NewMark, after: ViewedFile | undefined) =>
  after !== undefined || mark.lines !== undefined;

export const markViewed = (
  saved: ViewedFiles,
  marks: readonly NewMark[],
  times: Times,
): ViewedFiles => {
  const known = new Map(saved.files.map((file) => [keyOf(file), file]));
  const done = new Set<string>();
  const first: MarkedFile[] = [];

  for (const mark of marks) {
    const id = keyOf(mark);
    const before = known.get(id);
    const file = applyMark(before, mark, times);

    if (mark.viewed && isComplete(file)) {
      done.add(id);
    }

    if (isReturnedBy(mark, before) && isStartedBy(mark, file) && !isComplete(file)) {
      first.push({ path: mark.path, deleted: mark.deleted });
    }

    known.delete(id);

    if (file) {
      known.set(id, file);
    }
  }

  const queue = requeue(saved.queue ?? [], { done, first });
  const marked = new Set(marks.map(keyOf));
  const cleared = (saved.cleared ?? []).filter((file) => !marked.has(keyOf(file)));

  return savedOf({ ...saved, files: [...known.values()], queue, cleared });
};

export const placeViewed = (
  { files, queue = [], cleared = [], ...saved }: ViewedFiles,
  places: readonly PlacedFile[],
): ViewedFiles => {
  const known = new Map(files.map((file) => [keyOf(file), file]));
  const waiting = new Set(queue.map(keyOf));

  // Another window can have viewed a file since, or put it in the queue. Neither may get lost.
  const moved = places.flatMap((placed) => {
    const id = keyOf(placed);
    const file = known.get(id);
    const state = file && placed.changes && readViewed(file, placed.changes);

    if (state?.viewed === true) {
      return [];
    }

    // A changed file comes back first even before its place has been saved.
    if (placed.following && !waiting.has(id)) {
      return state?.returned === true ? [{ ...placed, following: undefined }] : [];
    }

    const isUnseen = placed.place === 'cleared' && placed.waited !== true;
    const isQueued = isUnseen && waiting.has(id);

    return isQueued ? [] : [placed];
  });

  const putBack = moved.filter(({ place }) => place === 'files').map(keyOf);
  const others = new Set(putBack);
  const sorted = moved.filter(({ place }) => place !== 'uncleared');

  const kept = files.map((file) =>
    isComplete(file) && others.has(keyOf(file)) ? { ...file, putBack: true as const } : file,
  );

  return savedOf({
    ...saved,
    files: kept,
    queue: placeFiles(queue, sorted),
    cleared: clearFiles(cleared, moved),
  });
};

/**
 * Moves what is saved about files to their new names, unless something is saved there already. A
 * window that was opened earlier does not know that a file got its old name back, so what a later one
 * marked stays.
 */
export const followRenames = (
  { files, queue = [], cleared = [], ...saved }: ViewedFiles,
  renamed: readonly RenamedFile[],
  times?: Times,
): ViewedFiles => {
  const later = new Set(
    files.flatMap((file) => (times && latestOf(file, times) > times.opened ? [keyOf(file)] : [])),
  );

  const known = new Set([...files, ...queue, ...cleared].map(keyOf));

  const names = new Map(
    renamed.flatMap(({ path, from }) =>
      known.has(keyOf({ path, deleted: false })) || later.has(keyOf({ path: from, deleted: false }))
        ? []
        : [[from, path]],
    ),
  );

  const follow = <F extends MarkedFile>(file: F): F => {
    const path = file.deleted ? undefined : names.get(file.path);

    return path === undefined ? file : { ...file, path };
  };

  return savedOf({
    ...saved,
    files: files.map(follow),
    queue: queue.map(follow),
    cleared: cleared.map(follow),
  });
};

/** Remembers the branch to compare with, or forgets it. */
export const chooseBase = (saved: ViewedFiles, base: ChosenBase | undefined): ViewedFiles =>
  savedOf({ ...Struct.omit(saved, ['base']), ...(base ? { base } : {}) });
