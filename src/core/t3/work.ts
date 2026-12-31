import { Schema } from 'effect';

/**
 * Whether Lagotto can read the threads of T3. It was never connected when that is `missing` here or
 * `off`. After that, T3 has `stopped`, or the sign-in is `on` or has `ended`.
 */
export const T3State = Schema.Literals(['missing', 'off', 'stopped', 'on', 'ended']);

export type T3State = typeof T3State.Type;

/** Whether an agent works on a branch. One that waits for the reader does not. */
export const WorkState = Schema.Literals(['works', 'idle']);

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
  title: Schema.String,
  folder: Schema.optionalKey(Schema.String),
  elsewhere: Schema.optionalKey(Schema.Struct({ computer: Schema.String, ...AwayBranch.fields })),
});

export type Work = typeof Work.Type;

/** A project on this computer that T3 has and Lagotto does not. */
export const NewProject = Schema.Struct({
  name: Schema.String,
  folder: Schema.String,
  /** The folder as people write it. */
  path: Schema.String,
  /** The one whose state changed last comes first. */
  threads: Schema.Array(
    Schema.Struct({
      state: WorkState,
      title: Schema.String,
      /** Where it works on this computer. */
      folder: Schema.optionalKey(Schema.String),
      /** The other computer where it works. */
      computer: Schema.optionalKey(Schema.String),
    }),
  ),
});

export type NewProject = typeof NewProject.Type;

export const FoundT3 = Schema.Struct({
  state: T3State,
  /** Why the saved connection does not count. */
  problem: Schema.optionalKey(Schema.String),
  /** The other computers that T3 tells about, by name. */
  computers: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The thread whose state changed last comes first. */
  work: Schema.Array(Work),
  newProjects: Schema.optionalKey(Schema.Array(NewProject)),
});
