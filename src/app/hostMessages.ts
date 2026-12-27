import { Schema } from 'effect';

/** What the window asks of the host. A connection comes with its port. */
export const HostRequest = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('connect') }),
  Schema.Struct({ kind: Schema.Literal('close') }),
  Schema.Struct({
    kind: Schema.Literal('answer'),
    id: Schema.Int,
    folder: Schema.UndefinedOr(Schema.String),
  }),
]);

/** What only the window knows. The answer is a folder, or nothing. */
export const HostQuestion = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('pick'), id: Schema.Int }),
  Schema.Struct({ kind: Schema.Literal('dropped'), id: Schema.Int, folder: Schema.String }),
]);
