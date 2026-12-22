import { Schema } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';

import { ChoiceChanges, Choices } from './choices.ts';
import { Group } from './fileGroups.ts';

export const Side = Schema.Literals(['before', 'after']);

/**
 * The first old and the first new line of a page, or the next ones when it has none. Then which of
 * the two comes first.
 */
const Start = Schema.Tuple([Schema.Int, Schema.Int, Schema.Literals([0, 1])]);

const Pages = Schema.Struct({
  first: Schema.Int,
  pages: Schema.Array(Schema.Int),
  breaks: Schema.optionalKey(Schema.Array(Schema.Int)),
});

export const Review = Schema.Struct({
  branch: Schema.String,
  base: Schema.String,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      ...Pages.fields,
      /** The pages in one column, when they differ from those in two. */
      unified: Schema.optionalKey(
        Schema.Struct({
          ...Pages.fields,
          /** Where each page starts, to find a line again in the other layout. */
          starts: Schema.Struct({ split: Schema.Array(Start), unified: Schema.Array(Start) }),
        }),
      ),
      markdown: Schema.optionalKey(Schema.Boolean),
      image: Schema.optionalKey(Schema.Boolean),
      picture: Schema.optionalKey(Schema.Boolean),
      status: Schema.String,
      from: Schema.optionalKey(Schema.String),
      mode: Schema.optionalKey(Schema.String),
      group: Group,
      reason: Schema.optionalKey(Schema.String),
      additions: Schema.Int,
      deletions: Schema.Int,
    }),
  ),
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

const PageBatch = Schema.Array(Schema.Int).check(Schema.isMaxLength(pageBatchLimit));

export class Reviews extends RpcGroup.make(
  Rpc.make('readReview', { success: Review, error: ReviewError }),
  Rpc.make('readChoices', {
    success: Schema.Struct({ choices: Choices, problem: Schema.optionalKey(Schema.String) }),
  }),
  Rpc.make('saveChoices', { payload: { changes: ChoiceChanges }, error: ReviewError }),
  Rpc.make('readBase', {
    payload: { index: Schema.Int },
    success: Schema.String,
    error: ReviewError,
  }),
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
