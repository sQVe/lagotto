import { Schema } from 'effect';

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
