import { Schema } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';

import { ChoiceChanges, Choices } from './choices.ts';
import { Group } from './fileGroups.ts';

export const Side = Schema.Literals(['before', 'after']);

export const Review = Schema.Struct({
  branch: Schema.String,
  base: Schema.String,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      first: Schema.Int,
      pages: Schema.Array(Schema.Int),
      markdown: Schema.optionalKey(Schema.Boolean),
      image: Schema.optionalKey(Schema.Boolean),
      picture: Schema.optionalKey(Schema.Boolean),
      breaks: Schema.optionalKey(Schema.Array(Schema.Int)),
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
