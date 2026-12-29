import { Schema } from 'effect';

/**
 * Whether Lagotto can read the threads of T3 on this computer. It has no sign-in when that is
 * `missing` here or `off`. After that, T3 has `stopped`, answers in a way that Lagotto does not know
 * when it has `changed`, or the sign-in is `on` or has `ended`.
 */
export const T3State = Schema.Literals(['missing', 'off', 'stopped', 'changed', 'on', 'ended']);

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

export const OpenedThread = Schema.Struct({
  /** Its worktree, once Lagotto can show it. */
  folder: Schema.optionalKey(Schema.String),
  /** Its branch on another computer, as long as that has no worktree here. */
  away: Schema.optionalKey(Schema.Struct({ computer: Schema.String, ...AwayBranch.fields })),
  /** When the reader opened it, in milliseconds by the clock of this computer. */
  at: Schema.Finite,
});

export type OpenedThread = typeof OpenedThread.Type;

/** Another computer whose T3 Lagotto reads too. */
export const OtherComputer = Schema.Struct({ name: Schema.String, state: T3State });

export type OtherComputer = typeof OtherComputer.Type;

export const FoundT3 = Schema.Struct({
  state: T3State,
  /** Why the saved connection does not count. */
  problem: Schema.optionalKey(Schema.String),
  others: Schema.optionalKey(Schema.Array(OtherComputer)),
  /** The thread that the reader opened last comes first. */
  work: Schema.Array(Work),
  /** Whether Lagotto goes along to the thread that is open in T3. */
  isFollowing: Schema.optionalKey(Schema.Boolean),
  /** The thread that the reader opened last on any of these computers, while Lagotto follows. */
  opened: Schema.optionalKey(OpenedThread),
});

export type FoundT3 = typeof FoundT3.Type;
