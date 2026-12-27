import { Effect, Option } from 'effect';

import { showComment } from '../../core/comments/comments.ts';
import type { SavedComment } from '../../core/comments/comments.ts';
import type { readReview } from '../../core/git/git.ts';
import { commentSince } from '../../core/git/since/carry.ts';
import type { Since } from '../../core/git/since/since.ts';
import { countLines, noLines, sharedLines } from '../../core/lineRanges.ts';
import type { LineRange, Lines } from '../../core/lineRanges.ts';
import { noFile } from '../../core/review.ts';
import type { ShownComment, ShownLinesComment } from '../../core/review.ts';

/** A file and the lines that comments are about. */
type CommentedFile = Parameters<Since['open']>[0][number];

type Whole = Effect.Success<ReturnType<typeof readReview>>;

type Comment = typeof ShownComment.Type;

type LinesComment = typeof ShownLinesComment.Type;

type File = Pick<Whole['files'][number], 'path' | 'from'> & { readonly status?: string };

type Saved = ReadonlyMap<string, SavedComment>;

interface Known {
  readonly whole: Whole;
  readonly since: Since;
  readonly saved: Saved;
  /** What `deletedBefore` finds. */
  readonly deleted: ReadonlySet<string>;
}

interface Moved {
  readonly comment: Comment;
  /** The file that it is in, unless that is out of both views. */
  readonly file: File | undefined;
}

/** More lines than fit on a screen say no more about what a comment is about. */
const mostShown = 40;

const lastLines = ([from, to]: LineRange): LineRange => [Math.max(from, to - mostShown + 1), to];

/** The file of a comment that is out of the whole review, unless the version on screen lacks it. */
const findLeft = Effect.fn('findLeft')(function* (saved: SavedComment | undefined, since: Since) {
  if (!saved || saved.about.kind === 'review') {
    return undefined;
  }

  const { path, from = path } = saved.about;
  const names = new Set([path, from]);

  const renamed = Array.from(since.files).find(([, file]) => names.has(file.from ?? ''));
  const [found = path] = since.files.has(path) ? [path] : (renamed ?? []);

  if (since.files.has(found)) {
    return { path: found };
  }

  const versions = yield* Effect.option(since.readVersions(path));
  const isThere = Option.isSome(versions) && versions.value.new.length > 0;

  return isThere ? { path } : undefined;
});

/**
 * The same comment, about the version that was on screen only. A changed line has a comment on its
 * old version too, which is that of the base. A comment on removed lines only is about those, which
 * can be back.
 */
const onShown = (saved: SavedComment, side: 'old' | 'new'): SavedComment => {
  if (saved.about.kind !== 'lines') {
    return saved;
  }

  const hasNew = saved.about.quotes.some((quote) => quote.side === 'new');

  const quotes = saved.about.quotes.flatMap((quote) =>
    quote.side === 'new' || !hasNew ? [{ ...quote, side }] : [],
  );

  return { ...saved, about: { ...saved.about, quotes } };
};

/**
 * Looks for the code of a comment in both versions of the comparison, as the whole review does in its
 * own. Lines that are gone stay where they were, unless others took their place.
 */
const findAgain = Effect.fn('findAgain')(function* (
  since: Since,
  saved: SavedComment,
  { path }: File,
) {
  const versions = yield* since.readVersions(path);

  // Both versions are the same, and the diff shows the lines of a comment in the new one.
  if (!since.files.has(path)) {
    return showComment(onShown(saved, 'new'), 0, versions);
  }

  const asWritten = showComment(saved, 0, versions);

  // The reader can have written it in the comparison, on both of its versions.
  if (asWritten.kind === 'lines' && !asWritten.was) {
    return asWritten;
  }

  const found = showComment(onShown(saved, 'new'), 0, versions);
  const earlier = showComment(onShown(saved, 'old'), 0, versions);

  if (found.kind !== 'lines' || earlier.kind !== 'lines') {
    return found;
  }

  const changed = since.files.get(path)?.changed ?? noLines;
  const isReplaced = countLines(sharedLines(changed, { ...found.lines, old: [] })) > 0;

  return found.was && !earlier.was && !isReplaced ? earlier : found;
});

/** Reads the old code of a comment, to show it when its lines are not in the comparison. */
const readOldCode = Effect.fn('readOldCode')(function* (
  whole: Whole,
  { index, lines }: LinesComment,
) {
  if (lines.old.length === 0) {
    return [];
  }

  const versions = yield* Effect.option(whole.readVersions(index));
  const old = Option.getOrUndefined(versions)?.old ?? [];

  return lines.old.map(([start, end]) => old.slice(start - 1, end).join('\n'));
});

/** Where to show a comment on old lines that no edit since is about: at those, or above where they were. */
const findNear = ({ old }: Lines, side: 'old' | 'new', map: ReturnType<Since['mapToNow']>) => {
  const still: Lines = { ...noLines, [side]: map?.toAfter(old) ?? [] };

  if (old.length > 0 && countLines(still) === countLines({ ...noLines, old })) {
    return { near: still, isThere: true };
  }

  const above = map?.nearest(old.at(-1)?.[1] ?? 1) ?? 1;
  const near: Lines = { ...noLines, [side]: [[above, above]] };

  return { near, isThere: false };
};

/** Moves a comment on lines with those that did not change since. */
const moveLines = Effect.fn('moveLines')(function* (
  { whole, since }: { readonly whole: Whole; readonly since: Since },
  comment: LinesComment,
  { path, from: first = path, status }: File,
) {
  const { from = path, changed = noLines } = since.files.get(path) ?? {};
  const code = yield* readOldCode(whole, comment);
  const map = since.mapToStart(first, from);
  const side = status === 'D' ? 'old' : 'new';
  // A deleted file has no lines but those that went.
  const remaining = side === 'old' ? map : since.mapToNow(first, path);
  const { near, isThere } = findNear(comment.lines, side, remaining);
  const gone = isThere ? { near } : { near, code };

  return commentSince(comment, { map, since: changed }, gone);
});

/**
 * The files that the branch deleted before the start. The comparison has them only for their comments,
 * with the lines of the base.
 */
export const deletedBefore = (whole: Pick<Whole, 'files'>, since: Since): ReadonlySet<string> => {
  const deleted = whole.files.filter(({ status }) => status === 'D');
  const there = new Set(whole.files.flatMap(({ path, status }) => (status === 'D' ? [] : [path])));

  return new Set(
    deleted.flatMap(({ path }) => (since.files.has(path) || there.has(path) ? [] : [path])),
  );
};

/** Says where the comments of the whole review are in the comparison, before that is opened. */
export const moveComments = Effect.fn('moveComments')(function* (
  { whole, since, saved, deleted }: Known,
  shown: readonly Comment[],
) {
  /** Finds a line that only the comparison shows, so that the whole review lost the comment. */
  const findLost = Effect.fnUntraced(function* ({ id, was, lines }: LinesComment, file: File) {
    const own = saved.get(id);

    const isOnOld =
      own?.about.kind === 'lines' && own.about.quotes.some(({ side }) => side === 'old');

    // The base can differ from the version whose lines it was written on.
    const lacksOld = isOnOld && lines.old.length === 0;
    const isLost = was !== undefined || lacksOld;

    if (!isLost || !own) {
      return undefined;
    }

    const found = yield* findAgain(since, own, file);
    const isFound = found.kind === 'lines' && !found.was;
    const changed = since.files.get(file.path)?.changed ?? noLines;

    return isFound && countLines(sharedLines(changed, found.lines)) > 0 ? found : undefined;
  });

  const moveOne = Effect.fnUntraced(function* (comment: Comment) {
    if (comment.kind === 'review') {
      return { comment, file: undefined };
    }

    const file = whole.files[comment.index];

    if (!file) {
      const own = saved.get(comment.id);
      const left: File | undefined = yield* findLeft(own, since);

      return { comment: own && left ? yield* findAgain(since, own, left) : comment, file: left };
    }

    if (comment.kind === 'file' || deleted.has(file.path)) {
      return { comment, file };
    }

    const lost = yield* findLost(comment, file);

    return { comment: lost ?? (yield* moveLines({ whole, since }, comment, file)), file };
  });

  return yield* Effect.forEach(shown, moveOne);
});

/** The lines that have to be there because of a comment. */
const linesFor = (
  { comment, file }: Moved,
  { since, deleted }: Pick<Known, 'since' | 'deleted'>,
): LineRange[] => {
  if (!file || comment.kind === 'review') {
    return [];
  }

  if (comment.kind === 'lines') {
    const side = deleted.has(file.path) ? 'old' : 'new';

    return comment.lines[side].slice(-1).map(lastLines);
  }

  const changed = since.files.get(file.path)?.changed ?? noLines;

  return countLines(changed) > 0 ? [] : [[1, 1]];
};

/** The lines to show because of comments. A comment on a whole file needs some of its code too. */
export const commentedFiles = (
  moved: readonly Moved[],
  known: Pick<Known, 'since' | 'deleted'>,
): CommentedFile[] => {
  const lines = new Map<string, LineRange[]>();

  for (const one of moved) {
    const path = one.file?.path ?? '';
    const own = linesFor(one, known);

    if (own.length > 0) {
      lines.set(path, [...(lines.get(path) ?? []), ...own]);
    }
  }

  return Array.from(lines, ([path, ranges]) => ({
    path,
    lines: ranges,
    ...(known.deleted.has(path) ? { deleted: true as const } : {}),
  }));
};

export const placeIn = (files: readonly File[]): ((moved: Moved) => Comment) => {
  const indices = new Map(files.map((file, index) => [file.path, index]));

  return ({ comment, file }) => {
    if (!file || comment.kind === 'review') {
      return comment;
    }

    const index = indices.get(file.path);

    return index === undefined
      ? { ...comment, index: noFile, path: file.path }
      : { ...comment, index };
  };
};
