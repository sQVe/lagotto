import { Schema } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';

import { Lines } from '../lineRanges.ts';
import { ChoiceChanges, Choices } from './choices.ts';
import { Group } from './fileGroups.ts';

export const Side = Schema.Literals(['before', 'after']);

/** The first old and the first new line of a page, or the next ones when it has none. */
const Start = Schema.Tuple([Schema.Int, Schema.Int]);

/**
 * The row of a file where a change starts, its line in the new version or 0 without lines, and the
 * old line when it starts with lines only removed.
 */
const Stop = Schema.Tuple([Schema.Int, Schema.Int, Schema.optionalKey(Schema.Int)]);

/**
 * Unchanged lines that the diff leaves out: the first old and new one, and how many there are. The
 * number of lines after the last change is not known until the old file is read.
 */
const Gap = Schema.Tuple([Schema.Int, Schema.Int, Schema.optionalKey(Schema.Int)]);

const pages = {
  first: Schema.Int,
  pages: Schema.Array(Schema.Int),
  breaks: Schema.optionalKey(Schema.Array(Schema.Int)),
  /** Where to stop on the way from change to change. */
  stops: Schema.optionalKey(Schema.Array(Stop)),
};

/** Both layouts of a diff. */
const layouts = {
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

export const Review = Schema.Struct({
  branch: Schema.String,
  base: Schema.String,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      ...layouts,
      /** The diff without whitespace changes, when that hides something. */
      quiet: Schema.optionalKey(Quiet),
      markdown: Schema.optionalKey(Schema.Boolean),
      image: Schema.optionalKey(Schema.Boolean),
      picture: Schema.optionalKey(Schema.Boolean),
      status: Schema.String,
      from: Schema.optionalKey(Schema.String),
      mode: Schema.optionalKey(Schema.String),
      group: Group,
      reason: Schema.optionalKey(Schema.String),
    }),
  ),
});

/** A file of which only some changed lines are viewed. */
export const Part = Schema.Struct({
  index: Schema.Int,
  lines: Lines,
  /** How many changed lines are not viewed. */
  left: Schema.Int,
});

/** Which files the reviewer has viewed. */
export const Marks = Schema.Struct({
  viewed: Schema.Array(Schema.Int),
  parts: Schema.Array(Part),
  /** Files that changed after they were viewed. */
  changed: Schema.Array(Schema.Int),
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

export const pageBatchLimit = 16;

export const PageResult = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), text: Schema.String }),
  Schema.Struct({ ok: Schema.Literal(false), message: Schema.String }),
]);

const Headings = Schema.Array(
  Schema.Struct({ gap: Schema.Int, line: Schema.Int, text: Schema.String }),
);

/** The old version of a file, as far as it tells about the hidden lines. */
const OldFile = Schema.Struct({
  lines: Schema.Int,
  /** The part of the file that the code below a gap starts in, and the line where it starts. */
  headings: Headings,
  /** The same for the diff without whitespace changes. */
  quietHeadings: Schema.optionalKey(Headings),
});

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

const PageBatch = Schema.Array(Schema.Int).check(Schema.isMaxLength(pageBatchLimit));

export class Reviews extends RpcGroup.make(
  Rpc.make('readReview', {
    success: Schema.Struct({ review: Review, marks: Marks }),
    error: ReviewError,
  }),
  Rpc.make('saveMarks', { payload: { marks: Schema.Array(Mark) }, error: ReviewError }),
  Rpc.make('readChoices', {
    success: Schema.Struct({ choices: Choices, problem: Schema.optionalKey(Schema.String) }),
  }),
  Rpc.make('saveChoices', { payload: { changes: ChoiceChanges }, error: ReviewError }),
  Rpc.make('readBase', {
    payload: { index: Schema.Int },
    success: Schema.String,
    error: ReviewError,
  }),
  Rpc.make('readOldFile', {
    payload: { index: Schema.Int },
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
) {}
