import { Schema } from 'effect';

/** The branch that the reader wants as the default one of a project. */
export const NamedDefault = Schema.Struct({
  name: Schema.String,
  /** Whether it is there. If not, the review goes on with the usual one. */
  isFound: Schema.Boolean,
});

/** The branch to compare with, or nothing for the default one. */
export const PickedBase = Schema.Struct({
  /** The repository and branch that it was picked for, because others can take their place. */
  repository: Schema.String,
  branch: Schema.String,
  name: Schema.NullOr(Schema.String),
});

const CountedBase = Schema.Struct({
  name: Schema.String,
  /** How many files the diff with it has. */
  files: Schema.Int,
});

/** The branches to compare with. */
export const Bases = Schema.Struct({
  /** The branch that this one is built on. */
  parent: Schema.optionalKey(CountedBase),
  /** Whether it only shares commits with this one. */
  isGuess: Schema.optionalKey(Schema.Literal(true)),
  default: CountedBase,
  /** The other ones, the newest first. */
  others: Schema.Array(Schema.String),
});
