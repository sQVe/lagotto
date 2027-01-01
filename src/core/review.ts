import { Schema } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';

import { Bases, NamedDefault, PickedBase } from './bases.ts';
import { ChoiceChanges, Choices } from './choices/choices.ts';
import { Group } from './fileGroups.ts';
import { LineRanges, Lines } from './lineRanges.ts';

export const Side = Schema.Literals(['before', 'after']);

/** The first old and the first new line of a page, or the next ones when it has none. */
export const Start = Schema.Tuple([Schema.Int, Schema.Int]);

export type Start = typeof Start.Type;

/**
 * The row of a file where a change starts, its line in the new version or 0 without lines, and the
 * old line when it starts with lines only removed.
 */
const Stop = Schema.Tuple([Schema.Int, Schema.Int, Schema.optionalKey(Schema.Int)]);

/**
 * Edited lines without unchanged ones between them: the row of the file where they start, the first
 * old line and how many are removed, and the first new line and how many are added.
 */
const Edit = Schema.Tuple([Schema.Int, Schema.Int, Schema.Int, Schema.Int, Schema.Int]);

/**
 * Unchanged lines that the diff leaves out: the first old and new one, and how many there are. The
 * number of lines after the last change is not known until the old file is read.
 */
const Gap = Schema.Tuple([Schema.Int, Schema.Int, Schema.optionalKey(Schema.Int)]);

const pages = {
  first: Schema.Int,
  pages: Schema.Array(Schema.Int),
  /** The pages that start a hunk, apart from the first. */
  breaks: Schema.optionalKey(Schema.Array(Schema.Int)),
  stops: Schema.optionalKey(Schema.Array(Stop)),
  edits: Schema.optionalKey(Schema.Array(Edit)),
};

export type Pages = Schema.Struct.Type<typeof pages>;

export const layouts = {
  ...pages,
  /** The pages in one column, when they differ from those in two. */
  unified: Schema.optionalKey(
    Schema.Struct({
      ...pages,
      /** Where each page starts, to find a line again in the other layout. */
      starts: Schema.Struct({ split: Schema.Array(Start), unified: Schema.Array(Start) }),
    }),
  ),
  /** What is hidden before the first hunk, between the hunks and after the last one. */
  gaps: Schema.optionalKey(Schema.Array(Gap)),
  additions: Schema.Int,
  deletions: Schema.Int,
  /** The unchanged new lines that comments are about, which the reader has to view too. */
  commented: Schema.optionalKey(LineRanges),
};

const Quiet = Schema.Struct({
  ...layouts,
  /** The changed lines that it shows. Some of them can be unchanged in the whole diff. */
  shown: Lines,
  /** The changed lines of the whole diff. */
  all: Lines,
  /** Where each page starts in two columns, to find a line again in the other diff. */
  starts: Schema.Struct({ quiet: Schema.Array(Start), whole: Schema.Array(Start) }),
});

/** What lagotto.json in the base says, for everyone who reviews the repository. */
export const LagottoFile = Schema.Struct({
  hide: Schema.Array(Schema.String),
  problem: Schema.optionalKey(Schema.String),
});

/** The status of a file that the review leaves alone, which Git has no letter for. */
export const unchangedStatus = '=';

export const ReviewFile = Schema.Struct({
  path: Schema.String,
  ...layouts,
  /** The diff without whitespace changes, when that hides something. */
  quiet: Schema.optionalKey(Quiet),
  /** Where each page starts, when the rows of the pages above it do not tell. */
  pageStarts: Schema.optionalKey(Schema.Array(Start)),
  markdown: Schema.optionalKey(Schema.Boolean),
  image: Schema.optionalKey(Schema.Boolean),
  picture: Schema.optionalKey(Schema.Boolean),
  status: Schema.String,
  from: Schema.optionalKey(Schema.String),
  /** The id of the old version, for a file that can hide lines. */
  old: Schema.optionalKey(Schema.String),
  mode: Schema.optionalKey(Schema.String),
  /** Differs from that in another review when the diff of the file does. */
  version: Schema.optionalKey(Schema.String),
  group: Group,
  reason: Schema.optionalKey(Schema.String),
  /** Whether an added line has a character that nobody can see, or that turns its direction. */
  hiddenCharacters: Schema.optionalKey(Schema.Boolean),
});

const { path, status, from, group, additions, deletions } = ReviewFile.fields;
const lineCounts = { additions, deletions };

/** A file with edits since an earlier load, for the view that does not show them alone. */
export const EditedFile = Schema.Struct({
  /** Whether the branch changes nothing else in it, so that both views show the same. */
  isAll: Schema.Boolean,
  path,
  status,
  from,
  group,
  ...lineCounts,
  /** The same without whitespace changes, when that hides something. */
  quiet: Schema.optionalKey(Schema.Struct(lineCounts)),
});

/** What the reader should know about the commit that the review compares with. */
export const BaseNote = Schema.Union([
  /** It is the default branch, while this branch is built on another one. */
  Schema.Struct({ kind: Schema.Literal('suggested'), name: Schema.String }),
  /** The chosen branch does not have it any more. */
  Schema.Struct({
    kind: Schema.Literal('earlier'),
    commit: Schema.String,
    /** Whether that branch is deleted, and not just rewritten. */
    isGone: Schema.Boolean,
  }),
  /** Changes from the default branch show too, because only this branch has them merged. */
  Schema.Struct({ kind: Schema.Literal('mixed') }),
]);

/** A review shows all changes of the branch, or only those since an earlier load. */
export const View = Schema.Literals(['whole', 'since']);

export const Review = Schema.Struct({
  session: Schema.optionalKey(Schema.Int),
  /** Names what was loaded, to show it in another view without loading again. */
  id: Schema.String,
  /** When the version was loaded that this is compared with, if it is. */
  since: Schema.optionalKey(Schema.Finite),
  /** The worktree that it is about. */
  folder: Schema.String,
  /** The shared Git folder. Another repository can take the place of this one in the same folder. */
  repository: Schema.String,
  branch: Schema.String,
  base: Schema.String,
  /** The default branch, when the reader chose another one to compare with. */
  defaultBase: Schema.optionalKey(Schema.String),
  /** The branch the reader chose, when it gives nothing to compare with any more. */
  leftBase: Schema.optionalKey(
    Schema.Struct({
      name: Schema.String,
      /** Whether its commits are in the default branch now. */
      isMerged: Schema.Boolean,
    }),
  ),
  baseNote: Schema.optionalKey(BaseNote),
  namedDefault: Schema.optionalKey(NamedDefault),
  lagottoFile: Schema.optionalKey(LagottoFile),
  files: Schema.Array(ReviewFile),
});

/** A file of which only some changed lines are viewed. */
export const Part = Schema.Struct({
  index: Schema.Int,
  lines: Lines,
  /** How many changed lines are not viewed. */
  left: Schema.Int,
});

/** A file to review. */
export const Queued = Schema.Struct({
  index: Schema.Int,
  /** Whether the reader put it off. */
  off: Schema.Boolean,
});

/** A file that the reader cleared without reading it. */
export const Cleared = Schema.Struct({
  index: Schema.Int,
  /** Whether it changed since, and so is one to view again. */
  changed: Schema.Boolean,
});

/** Where a file is now. One to review goes to the end of those that wait. */
export const Placed = Schema.Struct({
  index: Schema.Int,
  place: Schema.Literals(['review', 'files', 'cleared', 'uncleared']),
  off: Schema.optionalKey(Schema.Boolean),
  /** A neighbour that locates the move, only while it is still queued. */
  following: Schema.optionalKey(Schema.Literal(true)),
  /** Whether the reader took a file to clear out of the queue. */
  waited: Schema.optionalKey(Schema.Boolean),
});

export const PreviousMarks = Schema.Struct({
  session: Schema.optionalKey(Schema.Int),
  id: Schema.String,
  files: Schema.Array(Schema.Int),
  edits: Schema.optionalKey(Schema.Array(Schema.Int)),
});

/** Old and new numbers of matching changes, negative on the removed side. */
const Carried = Schema.Array(
  Schema.Struct({ index: Schema.Int, lines: Schema.Array(Schema.Tuple([Schema.Int, Schema.Int])) }),
);

export const Marks = Schema.Struct({
  carried: Schema.optionalKey(Carried),
  fromEdits: Schema.optionalKey(Carried),
  viewed: Schema.Array(Schema.Int),
  parts: Schema.Array(Part),
  /** Files that changed after they were viewed. */
  changed: Schema.Array(Schema.Int),
  /** The files to review, in order. Those that changed after they were viewed come first. */
  queue: Schema.Array(Queued),
  cleared: Schema.Array(Cleared),
  problem: Schema.optionalKey(Schema.String),
});

/**
 * Where a comment starts in its first line and ends in its last one, when it is not about whole
 * lines. All its lines are then of one version.
 */
const Characters = Schema.Tuple([Schema.Int, Schema.Int]);

export type Characters = typeof Characters.Type;

const aboutReview = { kind: Schema.tag('review'), id: Schema.String, text: Schema.String };

const aboutFile = {
  ...aboutReview,
  kind: Schema.tag('file'),
  /** The file it is in. */
  index: Schema.Int,
};

const covered = {
  lines: Lines,
  characters: Schema.optionalKey(Characters),
  /** The version whose last line the comment is under. */
  under: Schema.Literals(['old', 'new']),
};

/** Which part of a file something is about. */
export const Covered = Schema.Struct(covered);

const aboutLines = { ...aboutFile, kind: Schema.tag('lines'), ...covered };

/** Without a previous text the comment was absent. The editor keeps its id after a split. */
const previous = {
  before: Schema.optionalKey(Schema.String),
  split: Schema.optionalKey(Schema.String),
  prior: Schema.optionalKey(Schema.Array(Schema.String)),
  target: Schema.optionalKey(Schema.String),
};

export const Comment = Schema.Union([
  Schema.Struct({ ...aboutReview, ...previous }),
  Schema.Struct({ ...aboutFile, ...previous }),
  Schema.Struct({ ...aboutLines, ...previous }),
]);

export const ConfirmedComment = Schema.Struct({
  id: Schema.String,
  target: Schema.String,
  text: Schema.NullOr(Schema.String),
  refused: Schema.optionalKey(Schema.Literal(true)),
});

const ReviewComment = Schema.Struct(aboutReview);

export const LinesComment = Schema.Struct(aboutLines);

/** The file it was in, when that has left the review. */
const lastPath = { path: Schema.optionalKey(Schema.String) };

export const ShownLinesComment = Schema.Struct({
  ...aboutLines,
  ...lastPath,
  /** The code it was about, for each range of lines, when that has changed since. */
  was: Schema.optionalKey(Schema.Array(Schema.String)),
});

export const ShownComment = Schema.Union([
  ReviewComment,
  Schema.Struct({ ...aboutFile, ...lastPath }),
  ShownLinesComment,
]);

const Excerpts = Schema.Array(Schema.Array(Schema.String));

/** The lines of code in each range of old and of new lines. */
export const Code = Schema.Struct({ old: Excerpts, new: Excerpts });

export type Code = typeof Code.Type;

/** The code that a comment is about. */
export const CommentCode = Schema.Struct({ id: Schema.String, code: Code });

/** The file of a comment whose own file has left the review, until that is back. */
export const noFile = -1;

/** The file that a comment is in, if it is in one. */
export const commentedFile = (comment: typeof ShownComment.Type): number =>
  comment.kind === 'review' ? noFile : comment.index;

export const Comments = Schema.Struct({
  shown: Schema.Array(ShownComment),
  /** Where comments would be that are not saved, such as one that was deleted and can come back. */
  unsaved: Schema.optionalKey(Schema.Array(ShownComment)),
  problem: Schema.optionalKey(Schema.String),
});

export const Mark = Schema.Struct({
  index: Schema.Int,
  viewed: Schema.Boolean,
  /** The changed lines it is about, when that is not the whole file. */
  lines: Schema.optionalKey(Lines),
  /** Whether whitespace changes were hidden, so that the lines on screen finish the file. */
  quiet: Schema.optionalKey(Schema.Boolean),
});

export class ReviewError extends Schema.TaggedError<
  ReviewError,
  { readonly brand: unique symbol }
>()('ReviewError', { message: Schema.String }) {}

/** There is no review to go back to, and nothing that the reader has to know about that. */
export class NothingOpen extends Schema.TaggedError<
  NothingOpen,
  { readonly brand: unique symbol }
>()('NothingOpen', {}) {}

export const pageBatchLimit = 16;

export const PageResult = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), text: Schema.String }),
  Schema.Struct({ ok: Schema.Literal(false), message: Schema.String }),
]);

const Place = Schema.Tuple([Schema.Int, Schema.Int]);

export const FoundLine = Schema.Struct({
  file: Schema.Int,
  kind: Schema.Literals(['added', 'removed', 'unchanged']),
  /** Its number in the old version when it is removed, and in the new one otherwise. */
  line: Schema.Int,
  /**
   * The page of the file that holds it and its row there, in two columns and in one. Hidden code
   * that the reader opened has no page in the diff.
   */
  places: Schema.optionalKey(Schema.Tuple([Place, Place])),
  count: Schema.Int,
  /** The character of the line that each match starts at. */
  starts: Schema.Array(Schema.Int),
  /** The first match, between the text before it and a little of what is after it. */
  excerpt: Schema.Tuple([Schema.String, Schema.String, Schema.String]),
});

export const Found = Schema.Struct({
  lines: Schema.Array(FoundLine),
  /** Whether there are more matches than the limit. */
  more: Schema.Boolean,
  /** How many of the hidden files hold the text too. */
  hidden: Schema.Int,
});

export const matchLimit = 1000;

/**
 * The lines that a file shows and that can be outside its diff, by their numbers in the new version:
 * the hidden code that the reader opened, and every block that a rendered document draws.
 */
export const OpenedLines = Schema.Struct({ index: Schema.Int, lines: LineRanges });

export const SearchedFiles = Schema.Struct({
  files: Schema.Array(Schema.Int),
  /** Files to look into without listing their matches. */
  hidden: Schema.Array(Schema.Int),
  opened: Schema.Array(OpenedLines),
  /** The files that hide whitespace changes. */
  quiet: Schema.Array(Schema.Int),
});

/** A character of a line in a version of a file, where a name can be. */
export const NameAt = Schema.Struct({
  /** Also of a file that the review leaves alone. */
  path: Schema.String,
  side: Side,
  line: Schema.Int,
  character: Schema.Int,
  /** The last of some lines, to ask about the function around them and not about a name. */
  last: Schema.optionalKey(Schema.Int),
});

export const NamedPlace = Schema.Struct({
  /** Its file in the review, unless the review leaves that alone. */
  file: Schema.optionalKey(Schema.Int),
  path: Schema.String,
  line: Schema.Int,
  /** The characters of the line that are the name. */
  start: Schema.Int,
  end: Schema.Int,
  /** The name, between the text before it and a little of what is after it. */
  excerpt: Schema.Tuple([Schema.String, Schema.String, Schema.String]),
  /** What it is in, for a step on the way to a name, and whether the base does not have that. */
  caller: Schema.optionalKey(Schema.Struct({ name: Schema.String, isNew: Schema.Boolean })),
});

const NamedPlaces = Schema.Struct({
  /** How many there are, which can be more than the limit. */
  total: Schema.Int,
  places: Schema.Array(NamedPlace),
});

/** Where a name is defined and used. */
export const NamePlaces = Schema.Struct({
  name: Schema.String,
  /** The module it comes from, when its definition is out of reach. */
  from: Schema.optionalKey(Schema.String),
  definitions: NamedPlaces,
  passedIn: Schema.optionalKey(NamedPlaces),
  stopped: Schema.optionalKey(
    Schema.Union([Schema.Int, Schema.Literals(['value', 'parameter', 'caller', 'forwarded'])]),
  ),
  uses: NamedPlaces,
  /** What uses a new name, when that says enough about it. */
  only: Schema.optionalKey(Schema.Literals(['tests', 'nothing', 'new'])),
  /** Who uses a name that only new code uses, up to the first that was there before. */
  callers: Schema.optionalKey(NamedPlaces),
  /** The name whose users the rules cannot tell, so that the callers end there. */
  lost: Schema.optionalKey(Schema.String),
  /** Places with the same name that can lead somewhere else. */
  unknown: NamedPlaces,
  /** How many files that hold the name are too long to look in. */
  tooLong: Schema.Int,
  /** How many files in languages without rules may use the name. */
  otherLanguages: Schema.Int,
});

const Headings = Schema.Array(
  Schema.Struct({ gap: Schema.Int, line: Schema.Int, text: Schema.String }),
);

const OldFile = Schema.Struct({
  lines: Schema.Int,
  /** The part of the file that the code below a gap starts in, and the line where it starts. */
  headings: Headings,
  /** The same for the diff without whitespace changes. */
  quietHeadings: Schema.optionalKey(Headings),
  /**
   * Old lines of a declaration. Start includes the comment directly above it, which for a function
   * can also say what it is about.
   */
  scopes: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        first: Schema.Int,
        last: Schema.Int,
        start: Schema.Int,
        about: Schema.optionalKey(
          Schema.Struct({ sentence: Schema.String, comment: Schema.String }),
        ),
      }),
    ),
  ),
});

export type OldFile = typeof OldFile.Type;

const hiddenLimit = 96;
const firstLine = Schema.Int.check(Schema.isGreaterThan(0));

/** Unchanged lines of a file that the diff leaves out, from an old and a new line on. */
export const HiddenLines = Schema.Struct({
  index: Schema.Int,
  old: firstLine,
  next: firstLine,
  lines: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: hiddenLimit })),
  /** Whether whitespace changes are hidden too, so that the lines are those of the new version. */
  quiet: Schema.optionalKey(Schema.Boolean),
});

export type HiddenLines = typeof HiddenLines.Type;

/** A line of the new version of a file. */
export const FileLine = Schema.Struct({ index: Schema.Int, line: firstLine });

const PageBatch = Schema.Array(Schema.Int).check(Schema.isMaxLength(pageBatchLimit));

/** A repository that was opened in Lagotto. */
export const Repository = Schema.Struct({
  /** The shared Git folder, which stands for the repository. */
  folder: Schema.String,
  name: Schema.String,
  /** The name of its folder, when the reader gave it another. */
  folderName: Schema.optionalKey(Schema.String),
  /** Where it is, in short. */
  path: Schema.String,
  /** Whether the review is of it. */
  current: Schema.Boolean,
});

/** What the diff would show differently if it was read now. */
export const FoundChanges = Schema.Struct({
  /** The branch that is checked out now, when it is another one. */
  branch: Schema.optionalKey(Schema.String),
  /** The files of the review that changed, and whether they still differ from the base. */
  files: Schema.Array(Schema.Struct({ index: Schema.Int, differs: Schema.Boolean })),
  /** How many files would be new in the review. */
  added: Schema.Int,
});

export type FoundChanges = typeof FoundChanges.Type;

const SeenLine = Schema.Struct({
  side: Schema.Literals(['left', 'right']),
  number: Schema.Int,
  newNumber: Schema.optionalKey(Schema.Int),
  text: Schema.String,
  isChanged: Schema.Boolean,
  offset: Schema.Int,
  /** Both are pixels below the top of the screen: that of the first character on it, and of the line. */
  top: Schema.Finite,
  start: Schema.Finite,
});

/** Where the reader is in a review, to find it again after other edits. Files go by their place in `files`. */
export const ReadingPlace = Schema.Struct({
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      status: Schema.String,
      from: Schema.optionalKey(Schema.String),
      old: Schema.optionalKey(Schema.String),
    }),
  ),
  /** The file that is the current one, when that is not the one at the top. */
  picked: Schema.optionalKey(Schema.Int),
  /** The file at the top. */
  index: Schema.Int,
  /** Whether the top of the screen is past the header of that file. */
  isInside: Schema.Boolean,
  past: Schema.Finite,
  page: Schema.Int,
  lines: Schema.Array(SeenLine),
  rows: Schema.Array(Schema.Struct({ text: Schema.String, top: Schema.Finite })),
  below: Schema.Array(Schema.Struct({ index: Schema.Int, top: Schema.Finite })),
});

export type ReadingPlace = typeof ReadingPlace.Type;

const OpenedReview = Schema.Struct({
  review: Review,
  marks: Marks,
  comments: Comments,
  /** Where the reader was in it, when they were there before. */
  place: Schema.optionalKey(ReadingPlace),
});

/** A worktree of the repository, by the branch that is checked out there. */
export const ListedBranch = Schema.Struct({
  folder: Schema.String,
  /** The branch, or the name of the folder without one. */
  name: Schema.String,
  isDetached: Schema.Boolean,
  commit: Schema.String,
  /** Whether it has commits that the default branch lacks, or null if Git cannot compare them. */
  isAhead: Schema.NullOr(Schema.Boolean),
  /** Whether it has edits that are not committed. */
  isEdited: Schema.Boolean,
  /** Whether the branch it was pushed to is still there, as far as Git was last told. */
  remote: Schema.Literals(['none', 'there', 'deleted']),
  /** When a file or a commit in it last changed, and when it was made, in milliseconds. */
  changed: Schema.Finite,
  made: Schema.Finite,
  /** How many comments the reader has on it. */
  comments: Schema.Int,
  /** Nothing when the reader never opened it. */
  seen: Schema.optionalKey(
    Schema.Struct({
      /** When the reader last opened it. */
      at: Schema.Finite,
      /** Whether it holds something else now. */
      isOutdated: Schema.Boolean,
    }),
  ),
});

export type ListedBranch = typeof ListedBranch.Type;

export const ListedBranches = Schema.Struct({
  branches: Schema.Array(ListedBranch),
  /** When they were read. */
  now: Schema.Finite,
  /** The repository that the reader was in before the review on screen. */
  before: Schema.optionalKey(Schema.String),
});

/** Reviews that the reader can go back to, the one opened last first. */
export const OpenedLast = Schema.Struct({
  reviews: Schema.Array(
    Schema.Struct({
      folder: Schema.String,
      /** The branch, or the folder without one. */
      name: Schema.String,
      project: Schema.Struct({ name: Schema.String, path: Schema.String }),
      /** When it was last opened, in milliseconds. */
      opened: Schema.Finite,
      /** Whether it changed since. */
      isOutdated: Schema.Boolean,
      /** Whether another branch is checked out there now. */
      isMoved: Schema.optionalKey(Schema.Literal(true)),
    }),
  ),
  now: Schema.Finite,
});

export class Reviews extends RpcGroup.make(
  /**
   * Without a folder, it is the one that the host was started with, or else the last review. Without a
   * base, it is the one last chosen for the branch.
   */
  Rpc.make('readReview', {
    payload: {
      folder: Schema.optionalKey(Schema.String),
      base: Schema.optionalKey(PickedBase),
      previous: Schema.optionalKey(PreviousMarks),
    },
    success: OpenedReview,
    error: Schema.Union([ReviewError, NothingOpen]),
  }),
  Rpc.make('findOpened', { success: OpenedLast }),
  /** Shows a review that another connection has loaded, without loading again. */
  Rpc.make('showLoaded', {
    payload: { id: Schema.String, view: View, previous: Schema.optionalKey(PreviousMarks) },
    success: OpenedReview,
    error: ReviewError,
  }),
  Rpc.make('findBases', { success: Bases, error: ReviewError }),
  /** Without a repository, it is that of the review. */
  Rpc.make('findBranches', {
    payload: { repository: Schema.optionalKey(Schema.String) },
    success: ListedBranches,
    error: ReviewError,
  }),
  /** How many files of a listed worktree nobody viewed yet, without those that are hidden. */
  Rpc.make('countLeft', {
    payload: { folder: Schema.String },
    success: Schema.Int,
    error: ReviewError,
  }),
  /**
   * Finds the worktree to read for a folder that the reader picks now, or that they dropped. Nothing
   * when they pick none.
   */
  Rpc.make('findProject', {
    payload: { dropped: Schema.optionalKey(Schema.String) },
    success: Schema.NullOr(Schema.String),
    error: ReviewError,
  }),
  Rpc.make('findChanges', { success: Schema.NullOr(FoundChanges), error: ReviewError }),
  /** Finds what the review can be compared with, or nothing when there is nothing earlier. */
  Rpc.make('findSince', {
    success: Schema.NullOr(
      Schema.Struct({
        /** When that was loaded. */
        opened: Schema.Finite,
        /** Whether the reader copied comments then. */
        isCopied: Schema.Boolean,
        edits: Schema.Int,
        /** The files with edits. */
        files: Schema.Array(EditedFile),
      }),
    ),
    error: ReviewError,
  }),
  /** Says which comments were copied, so that a later load is compared with this one. */
  Rpc.make('noteCopy', {
    payload: { comments: Schema.Array(Schema.Struct({ id: Schema.String, text: Schema.String })) },
    error: ReviewError,
  }),
  /** The files that moved go to their places after the marks are saved. */
  Rpc.make('saveMarks', {
    payload: { marks: Schema.Array(Mark), places: Schema.optionalKey(Schema.Array(Placed)) },
    error: ReviewError,
  }),
  Rpc.make('saveComments', {
    payload: { comments: Schema.Array(Comment) },
    success: Schema.Array(ConfirmedComment),
    error: ReviewError,
  }),
  Rpc.make('savePlace', { payload: { place: ReadingPlace }, error: ReviewError }),
  Rpc.make('attachFile', {
    payload: { name: Schema.String, bytes: Schema.Uint8ArrayFromBase64 },
    success: Schema.Struct({ path: Schema.String, isPicture: Schema.Boolean }),
    error: ReviewError,
  }),
  /** The address of an attached picture. */
  Rpc.make('readAttachment', {
    payload: { path: Schema.String },
    success: Schema.String,
    error: ReviewError,
  }),
  /** Reads the code that comments are about. One whose file cannot be read is left out. */
  Rpc.make('readCommentCode', {
    payload: { comments: Schema.Array(LinesComment) },
    success: Schema.Array(CommentCode),
    error: ReviewError,
  }),
  /** Reads some lines of a file. One that the review leaves alone has no index. */
  Rpc.make('readCode', {
    payload: { index: Schema.optionalKey(Schema.Int), path: Schema.String, lines: Lines },
    success: Code,
    error: ReviewError,
  }),
  /** What is hidden in the repository comes with the choices once its review is read. */
  Rpc.make('readChoices', {
    success: Schema.Struct({
      choices: Choices,
      repositories: Schema.Array(Repository),
      problem: Schema.optionalKey(Schema.String),
      settingsProblem: Schema.optionalKey(Schema.String),
    }),
  }),
  /** Takes a project off the list, or puts it back. Its marks, comments and choices stay. */
  Rpc.make('setRemoved', {
    payload: { repository: Schema.String, isRemoved: Schema.Boolean },
    error: ReviewError,
  }),
  Rpc.make('saveChoices', { payload: { changes: ChoiceChanges }, error: ReviewError }),
  Rpc.make('readBase', {
    payload: { index: Schema.Int },
    success: Schema.String,
    error: ReviewError,
  }),
  Rpc.make('readOldFile', {
    payload: { index: Schema.Int, withScopes: Schema.Boolean },
    success: OldFile,
    error: ReviewError,
  }),
  Rpc.make('readHidden', { payload: HiddenLines, success: Schema.String, error: ReviewError }),
  Rpc.make('readPicture', {
    payload: { index: Schema.Int, side: Side },
    success: Schema.String,
    error: ReviewError,
  }),
  Rpc.make('readPage', {
    payload: { index: Schema.Int },
    success: Schema.String,
    error: ReviewError,
  }),
  Rpc.make('readPages', {
    payload: { indices: PageBatch },
    success: Schema.Array(PageResult),
    error: ReviewError,
  }),
  /** Runs the reader's saved editor command. The page never says which program or path. */
  Rpc.make('openInEditor', { payload: FileLine, error: ReviewError }),
  /**
   * Finds text in these files, in their order, and only whether hidden ones hold it. A newer search
   * stops an older one.
   */
  Rpc.make('searchText', {
    payload: { query: Schema.String, ...SearchedFiles.fields },
    success: Found,
    error: ReviewError,
  }),
  /** Finds where the name at a place is defined and used, or nothing when there is no name. */
  Rpc.make('findName', {
    payload: NameAt,
    success: Schema.UndefinedOr(NamePlaces),
    error: ReviewError,
  }),
  /** Finds files that the review leaves alone by their path, the best match first. */
  Rpc.make('findUnchanged', {
    payload: { query: Schema.String },
    success: Schema.Array(Schema.String),
    error: ReviewError,
  }),
  /** Finds the test, the style sheet or the code that belongs to a file by its name. */
  Rpc.make('findRelated', {
    payload: { path: Schema.String },
    success: Schema.Array(Schema.String),
    error: ReviewError,
  }),
  /** Adds the pages of such a file to those of the review. */
  Rpc.make('openUnchanged', {
    payload: { path: Schema.String },
    success: ReviewFile,
    error: ReviewError,
  }),
) {}
