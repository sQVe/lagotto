import { Effect } from 'effect';
import type { FileSystem, Scope } from 'effect';
import type { ChildProcessSpawner } from 'effect/process';

import type { SavedComment } from '../../core/comments/comments.ts';
import type { readReview } from '../../core/git/git.ts';
import { linesInWhole, linesLeft, viewedEdits, viewedSince } from '../../core/git/since/carry.ts';
import type { Carried } from '../../core/git/since/carry.ts';
import type { Since } from '../../core/git/since/since.ts';
import { addLines, countLines, noLines, removeLines, sharedLines } from '../../core/lineRanges.ts';
import type { Lines } from '../../core/lineRanges.ts';
import type {
  Comment,
  Comments,
  Mark,
  Marks,
  Part,
  Placed,
  ReviewError,
} from '../../core/review.ts';
import { keyOf } from '../../core/viewed/queue.ts';
import { commentedFiles, deletedBefore, moveComments, placeIn } from './comments.ts';

type Whole = Effect.Success<ReturnType<typeof readReview>>;

type Shown = Effect.Success<ReturnType<Since['open']>>;

type File = Pick<Whole['files'][number], 'path' | 'status' | 'from' | 'changed'>;

/** What the reader viewed that only the comparison shows. It counts until the next load. */
export type Seen = Map<string, Lines>;

/** The comparison as one window shows it. */
export interface SinceView {
  readonly review: Whole;
  readonly comments: typeof Comments.Type;
  /** The comments with their lines as the whole review has them. */
  readonly takeComments: (
    comments: readonly (typeof Comment.Type)[],
  ) => readonly (typeof Comment.Type)[];
  readonly showMarks: (marks: typeof Marks.Type) => typeof Marks.Type;
  /** What to save in the whole review. The rest is only seen here. */
  readonly takeMarks: (
    marks: readonly (typeof Mark.Type)[],
    places: readonly (typeof Placed.Type)[],
  ) => {
    readonly marks: readonly (typeof Mark.Type)[];
    readonly places: readonly (typeof Placed.Type)[];
  };
}

const idOf = ({ path, status }: File) => keyOf({ path, deleted: status === 'D' });

/** The comparison shows a file that was deleted before as unchanged code, with the numbers it had. */
const turn = ({ old, new: added }: Lines): Lines => ({ old: added, new: old });

const noteSeen = (
  seen: Seen,
  id: string,
  { viewed, picked }: { readonly viewed: boolean; readonly picked: Lines },
) => {
  const before = seen.get(id) ?? noLines;
  const after = viewed ? addLines(before, picked) : removeLines(before, picked);

  if (viewed || countLines(after) > 0) {
    seen.set(id, after);
  } else {
    seen.delete(id);
  }
};

/** What is viewed in the comparison, by what is viewed in the whole review and only here. */
const viewedIn = (file: Carried & { edited: Lines }, known: Lines, seenOnly = noLines): Lines => {
  // An edit that only the comparison shows was not on screen when the file was viewed.
  const edits = viewedEdits(file, file.edited, known);

  return viewedSince(file, known, addLines(edits, seenOnly));
};

/** Tells which file of the whole review each one here is, and what is viewed of it. */
const carryMarks = (
  { whole, since, deleted }: { whole: Whole; since: Since; deleted: ReadonlySet<string> },
  { files }: Shown,
  seen: Seen,
) => {
  const wholeIndices = new Map(whole.files.map((file, index) => [idOf(file), index]));
  const own = files.map((file) => wholeIndices.get(idOf(file)));
  const indices = new Map(own.map((index, here) => [index, here]));

  const carried = files.map(
    (
      file,
      here,
    ): Carried & {
      id: string;
      edited: Lines;
      commented: Lines;
      place: (lines: Lines) => Lines;
    } => {
      const wholeFile = whole.files[own[here] ?? -1];
      const { path, from = path, changed = noLines } = file;
      const place = deleted.has(path) ? turn : (lines: Lines) => lines;

      const commented = { old: [], new: file.commented ?? [] };

      return {
        id: idOf(file),
        place,
        whole: place(wholeFile?.changed ?? noLines),
        since: addLines(changed, commented),
        edited: changed,
        commented,
        map: wholeFile && since.mapToStart(wholeFile.from ?? wholeFile.path, from),
      };
    },
  );

  const moveAll = <A extends { readonly index: number }>(all: readonly A[]) =>
    all.flatMap((one) => {
      const index = indices.get(one.index);

      return index === undefined ? [] : [{ ...one, index }];
    });

  const showMarks = (marks: typeof Marks.Type): typeof Marks.Type => {
    const viewedWhole = new Set(marks.viewed);
    const parts = new Map(marks.parts.map((part) => [part.index, part.lines]));
    const viewed: number[] = [];
    const partly: (typeof Part.Type)[] = [];
    /** Files with a comment that the reader has not come back to. */
    const asked = new Set<number>();

    for (const [index, file] of carried.entries()) {
      const wholeIndex = own[index] ?? -1;
      const seenHere = seen.get(file.id);
      // The whole review knows better whether these are viewed.
      const shared = viewedSince(file, file.whole);
      const seenOnly = seenHere && removeLines(seenHere, shared);
      const isViewed = viewedWhole.has(wholeIndex);
      const known = isViewed ? file.whole : file.place(parts.get(wholeIndex) ?? noLines);
      const unseen = removeLines(file.commented, seenHere ?? noLines);
      // The reader viewed these before they asked for something there, so that says nothing.
      const lines = removeLines(viewedIn(file, known, seenOnly), unseen);
      const left = linesLeft(file.since, lines);
      const hasLines = countLines(file.since) > 0;
      const isSeen = hasLines ? left === 0 : isViewed || seenHere !== undefined;

      if (countLines(unseen) > 0) {
        asked.add(index);
      }

      if (isSeen) {
        viewed.push(index);
      } else if (countLines(lines) > 0) {
        partly.push({ index, lines, left });
      }
    }

    return {
      ...marks,
      viewed,
      parts: partly,
      changed: marks.changed.flatMap((index) => indices.get(index) ?? []),
      queue: moveAll(marks.queue),
      cleared: moveAll(marks.cleared).filter(({ index }) => !asked.has(index)),
    };
  };

  const takeMark = ({ index, viewed, lines, quiet }: typeof Mark.Type): (typeof Mark.Type)[] => {
    const file = files[index];
    const both = carried[index];

    if (!file || !both) {
      return [];
    }

    // The reader sees only these lines here, so a mark says nothing about the others.
    const picked = lines ? sharedLines(both.since, lines) : both.since;

    noteSeen(seen, idOf(file), { viewed, picked });

    const wholeIndex = own[index];

    if (wholeIndex === undefined) {
      return [];
    }

    const shared = linesInWhole(both, picked);
    const mark = { index: wholeIndex, viewed, ...(quiet === undefined ? {} : { quiet }) };

    if (countLines(shared) > 0) {
      return [{ ...mark, lines: both.place(shared) }];
    }

    // Such as a picture, of which there is nothing to view but the whole.
    return countLines(both.whole) === 0 && since.files.has(file.path) ? [mark] : [];
  };

  return {
    showMarks,
    takeMarks: (marks: readonly (typeof Mark.Type)[], places: readonly (typeof Placed.Type)[]) => ({
      marks: marks.flatMap(takeMark),
      places: places.flatMap(({ index, ...place }) => {
        const wholeIndex = own[index];

        return wholeIndex === undefined ? [] : [{ ...place, index: wholeIndex }];
      }),
    }),
  };
};

/** Opens the comparison with the comments of the whole review, for a window to show. */
export const openSinceView: (
  whole: Whole,
  since: Since,
  known: {
    readonly comments: typeof Comments.Type;
    /** What each comment is about, by its id. */
    readonly saved: ReadonlyMap<string, SavedComment>;
    readonly seen: Seen;
  },
) => Effect.Effect<
  SinceView,
  ReviewError,
  Scope.Scope | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
> = Effect.fn('openSinceView')(function* (whole, since, { comments, saved, seen }) {
  const { shown: all, unsaved = [], ...rest } = comments;
  const deleted = deletedBefore(whole, since);
  const known = { whole, since, saved, deleted };
  const moved = yield* moveComments(known, all);
  const others = yield* moveComments(known, unsaved);
  const shown = yield* since.open(commentedFiles(moved, known));
  const place = placeIn(shown.files);

  return {
    review: { ...whole, ...shown },
    comments: {
      ...rest,
      shown: moved.map(place),
      ...(others.length > 0 ? { unsaved: others.map(place) } : {}),
    },
    takeComments: (written) =>
      written.map((comment) => {
        const file = comment.kind === 'lines' ? shown.files[comment.index] : undefined;

        if (comment.kind !== 'lines' || !file || !deleted.has(file.path)) {
          return comment;
        }

        const lines = addLines(comment.lines, turn(comment.lines));

        return { ...comment, lines: { ...noLines, old: lines.old }, under: 'old' as const };
      }),
    ...carryMarks(known, shown, seen),
  };
});
