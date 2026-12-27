import { Schema } from 'effect';

/** Says to whoever started a runner why it stopped. */
export class RunError extends Schema.TaggedError<RunError, { readonly brand: unique symbol }>()(
  'RunError',
  { message: Schema.String },
) {}
