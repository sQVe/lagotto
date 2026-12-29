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

/**
 * Whether Lagotto follows the thread that is open in T3. It has no sign-in for that when it is
 * `never`, and the reader turned it off when it is `off`. After that, T3 has `stopped`, answers in a
 * way that Lagotto does not know when it has `changed`, or the sign-in is `on` or has `ended`.
 */
export const FollowState = Schema.Literals(['never', 'off', 'on', 'stopped', 'changed', 'ended']);

export type FollowState = typeof FollowState.Type;

export const OpenedThread = Schema.Struct({
  /** Its worktree, once Lagotto can show it. */
  folder: Schema.optionalKey(Schema.String),
  /** Its branch on another computer, as long as that has no worktree here. */
  away: Schema.optionalKey(Schema.Struct({ computer: Schema.String, ...AwayBranch.fields })),
  /** When the reader opened it, in milliseconds by the clock of this computer. */
  at: Schema.Finite,
});

export type OpenedThread = typeof OpenedThread.Type;

/** Another computer whose T3 is followed too. */
export const FollowedComputer = Schema.Struct({ name: Schema.String, state: FollowState });

export type FollowedComputer = typeof FollowedComputer.Type;

export const FoundT3 = Schema.Struct({
  state: T3State,
  /** Why the saved connection does not count. */
  problem: Schema.optionalKey(Schema.String),
  work: Schema.Array(Work),
  follow: Schema.optionalKey(
    Schema.Struct({
      state: FollowState,
      others: Schema.optionalKey(Schema.Array(FollowedComputer)),
      /** Why the saved sign-in does not count. */
      problem: Schema.optionalKey(Schema.String),
      /** The thread that the reader opened last, on any of these computers. */
      opened: Schema.optionalKey(OpenedThread),
    }),
  ),
});

/**
 * Turns following on or off. The first time needs a code from T3, which the host trades in. A link
 * from T3 on another computer adds that one.
 */
export const FollowT3 = Schema.Struct({
  isOn: Schema.Boolean,
  code: Schema.optionalKey(Schema.String),
});
