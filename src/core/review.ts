import { Schema } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';

export const Review = Schema.Struct({
  branch: Schema.String,
  base: Schema.String,
  files: Schema.Array(
    Schema.Struct({
      path: Schema.String,
      first: Schema.Int,
      pages: Schema.Array(Schema.Int),
      markdown: Schema.optionalKey(Schema.Boolean),
      breaks: Schema.optionalKey(Schema.Array(Schema.Int)),
      status: Schema.String,
      from: Schema.optionalKey(Schema.String),
      mode: Schema.optionalKey(Schema.String),
    }),
  ),
});

export class ReviewError extends Schema.TaggedError<
  ReviewError,
  { readonly brand: unique symbol }
>()('ReviewError', { message: Schema.String }) {}

export class Reviews extends RpcGroup.make(
  Rpc.make('readReview', { success: Review, error: ReviewError }),
  Rpc.make('readBase', {
    payload: { index: Schema.Int },
    success: Schema.String,
    error: ReviewError,
  }),
  Rpc.make('readPage', {
    payload: { index: Schema.Int },
    success: Schema.String,
    error: ReviewError,
  }),
) {}
