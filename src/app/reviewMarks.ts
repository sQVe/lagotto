import { Effect, Option } from 'effect';
import type { FileSystem } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { ChangedLines } from '../core/changedLines.ts';
import { countLines, noLines } from '../core/lineRanges.ts';
import type { Cleared, Part, Queued, PreviousMarks } from '../core/review.ts';
import { isEditedSince, keyOf } from '../core/viewed/queue.ts';
import type { ClearedFile, MarkedFile, RenamedFile } from '../core/viewed/queue.ts';
import { carryLines, followRenames, readViewed } from '../core/viewed/viewed.ts';
import type { ViewedFile, ViewedFiles } from '../core/viewed/viewed.ts';
import type { OpenReview } from './loadedReviews.ts';

interface ReadMarks {
  readonly viewed: number[];
  readonly parts: (typeof Part.Type)[];
  readonly changed: number[];
  /** Files that changed after all of them was viewed. */
  readonly returned: number[];
  readonly cleared: (typeof Cleared.Type)[];
}

export const markedFile = ({ path, status }: OpenReview['files'][number]): MarkedFile => ({
  path,
  deleted: status === 'D',
});

/** The files with another name than before, unless a new file has the old one. */
export const renamedFiles = (files: OpenReview['files']): RenamedFile[] => {
  const there = new Set(files.flatMap(({ path, status }) => (status === 'D' ? [] : [path])));

  return files.flatMap(({ path, from, status }) =>
    status === 'R' && from !== undefined && !there.has(from) ? [{ path, from }] : [],
  );
};

const addMark = (
  marks: ReadMarks,
  index: number,
  { viewed, changed, returned, lines, left }: ReturnType<typeof readViewed>,
) => {
  if (viewed) {
    marks.viewed.push(index);
  } else if (countLines(lines) > 0) {
    marks.parts.push({ index, lines, left });
  }

  if (changed) {
    marks.changed.push(index);
  }

  if (returned) {
    marks.returned.push(index);
  }
};

/** The files that wait for review, after those that the reader has to view again. */
export const readQueue = (
  { files }: Pick<OpenReview, 'files'>,
  saved: ViewedFiles,
  returned: readonly number[],
): (typeof Queued.Type)[] => {
  const { queue = [] } = followRenames(saved, renamedFiles(files));
  const indices = new Map(files.map((file, index) => [keyOf(markedFile(file)), index]));

  const waiting = queue.flatMap(({ off = false, ...file }) => {
    const index = indices.get(keyOf(file));

    return index === undefined ? [] : [{ index, off }];
  });

  const known = new Set(waiting.map(({ index }) => index));
  const first = returned.filter((index) => !known.has(index));

  return [...first.map((index) => ({ index, off: false })), ...waiting];
};

/** Compares what is saved about a file with what it changes now. */
const compareMark = (
  marks: ReadMarks,
  index: number,
  {
    file,
    clearing,
    now,
  }: {
    file: ViewedFile | undefined;
    clearing: typeof ClearedFile.Type | undefined;
    now: ChangedLines;
  },
) => {
  const read = file && readViewed(file, now);
  const isUnread = read?.viewed !== true && countLines(read?.lines ?? noLines) === 0;

  if (clearing && isUnread) {
    marks.cleared.push({ index, changed: isEditedSince(clearing, now) });
  } else if (read) {
    addMark(marks, index, read);
  }
};

/** Compares what is saved about each file with what it changes now. */
export const compareMarks: (
  review: Pick<OpenReview, 'files' | 'readChanges'>,
  saved: ViewedFiles,
) => Effect.Effect<
  { readonly marks: ReadMarks; readonly isComplete: boolean },
  never,
  FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> = Effect.fn('compareMarks')(function* (review, before) {
  const saved = followRenames(before, renamedFiles(review.files));
  const known = new Map(saved.files.map((file) => [keyOf(file), file]));
  const cleared = new Map(saved.cleared?.map((file) => [keyOf(file), file]));
  const marks: ReadMarks = { viewed: [], parts: [], changed: [], returned: [], cleared: [] };
  let isComplete = true;

  for (const [index, listed] of review.files.entries()) {
    const id = keyOf(markedFile(listed));
    const file = known.get(id);
    const clearing = cleared.get(id);

    if (file || clearing) {
      const now = yield* Effect.option(review.readChanges(index));

      if (Option.isNone(now)) {
        isComplete = false;
      } else {
        compareMark(marks, index, { file, clearing, now: now.value });
      }
    }
  }

  return { marks, isComplete };
});

const indicesIn = (after: OpenReview) => {
  const current = new Map(after.files.map((file, index) => [keyOf(markedFile(file)), index]));
  const renamed = new Map(after.files.map((file, index) => [file.from, index]));

  return (file: OpenReview['files'][number]) =>
    current.get(keyOf(markedFile(file))) ?? renamed.get(file.path);
};

/** Only files touched by a step need their earlier diff, while its snapshot is still open. */
const carryMarks = Effect.fn('carryMarks')(function* (
  before: OpenReview,
  after: OpenReview,
  indices: readonly number[],
) {
  const locate = indicesIn(after);
  const carried = [];

  for (const index of indices) {
    const file = before.files[index];

    if (!file) {
      continue;
    }

    const next = locate(file);

    if (next === undefined) {
      continue;
    }

    if (file.version !== undefined && file.version === after.files[next]?.version) {
      continue;
    }

    const pair = yield* Effect.option(
      Effect.all([before.readChanges(index), after.readChanges(next)]),
    );

    if (Option.isNone(pair)) {
      continue;
    }

    const [old, now] = pair.value;

    const lines = carryLines(old, now).flatMap((place, i) => {
      const from = place === undefined ? undefined : old.places[place];
      const to = now.places[i];

      return from === undefined || to === undefined ? [] : [[from, to] as const];
    });

    carried.push({ index, lines });
  }

  return carried;
});

export const matchSteps = Effect.fn('matchSteps')(function* (
  sessions: ReadonlyMap<
    number,
    {
      readonly loaded: { readonly id: string; readonly review: OpenReview };
      readonly review: OpenReview;
    }
  >,
  next: OpenReview,
  previous: typeof PreviousMarks.Type | undefined,
  edits: boolean,
) {
  if (previous?.session === undefined) {
    return {};
  }

  const old = sessions.get(previous.session);

  if (!old || old.loaded.id !== previous.id || old.review === next) {
    return {};
  }

  const indices = previous.edits ?? [];

  if (edits) {
    return { carried: yield* carryMarks(old.review, next, indices) };
  }

  const locate = indicesIn(old.loaded.review);
  const files = new Set(previous.files);

  for (const index of indices) {
    const file = old.review.files[index];
    const whole = file && locate(file);

    if (whole !== undefined) {
      files.add(whole);
    }
  }

  const carried = yield* carryMarks(old.loaded.review, next, Array.from(files));
  const fromEdits = yield* carryMarks(old.review, old.loaded.review, indices);

  return { carried, fromEdits };
});
