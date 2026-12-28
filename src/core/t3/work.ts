import { Schema } from 'effect';

/**
 * Whether Lagotto can read the threads of T3. It was never connected when that is `missing` here or
 * `off`. After that, T3 has `stopped`, or the sign-in is `on` or has `ended`.
 */
export const T3State = Schema.Literals(['missing', 'off', 'stopped', 'on', 'ended']);

export type T3State = typeof T3State.Type;

/** What T3 does on a branch: it needs the reader, works, or is done. */
export const WorkState = Schema.Literals(['asks', 'works', 'idle']);

export type WorkState = typeof WorkState.Type;

/** A branch that another computer can push to. */
export const PushedBranch = Schema.Struct({
  branch: Schema.String,
  /** The remote of the repository, by the name that it has on every computer. */
  remote: Schema.String,
});

export type PushedBranch = typeof PushedBranch.Type;

/** A branch that has no worktree here, but that another computer can have pushed. */
export const AwayBranch = Schema.Struct({ repository: Schema.String, ...PushedBranch.fields });

export type AwayBranch = typeof AwayBranch.Type;

/** A thread of T3, by the worktree here or by the branch on another computer. */
export const Work = Schema.Struct({
  state: WorkState,
  folder: Schema.optionalKey(Schema.String),
  elsewhere: Schema.optionalKey(Schema.Struct({ computer: Schema.String, ...AwayBranch.fields })),
});

export type Work = typeof Work.Type;

export const FoundT3 = Schema.Struct({
  state: T3State,
  /** Why the saved connection does not count. */
  problem: Schema.optionalKey(Schema.String),
  work: Schema.Array(Work),
});
