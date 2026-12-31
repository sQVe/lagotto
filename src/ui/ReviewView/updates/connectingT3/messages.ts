import { Schema } from 'effect';

import { AwayBranch, FoundT3, PushedBranch, T3State } from '../../../../core/t3/work.ts';

/** A commit that is pushed, and where from. */
export const FoundCommit = Schema.Struct({
  ...PushedBranch.fields,
  commit: Schema.String,
  computer: Schema.String,
});

/** What happens with T3, and with what the other computers in it pushed. */
export const t3Messages = {
  FoundT3: FoundT3.fields,
  /** Adds a project that T3 has. */
  PickedNewProject: { folder: Schema.String },
  /** The code from T3 that connects Lagotto to it. */
  TypedT3Code: { code: Schema.String },
  PressedConnectT3: {},
  /** T3 took the code or forgot the connection, or it went wrong. */
  AnsweredT3: {
    state: Schema.optionalKey(T3State),
    problem: Schema.optionalKey(Schema.String),
  },
  PressedDisconnectT3: {},
  /** Wants a branch here that another computer pushed. */
  PickedAway: AwayBranch.fields,
  CheckedOut: { ...AwayBranch.fields, folder: Schema.String },
  FailedCheckOut: { ...AwayBranch.fields, problem: Schema.String },
  /** Asked the remote for what another computer pushed. */
  FoundPushed: { version: Schema.Int, pushed: Schema.NullOr(FoundCommit) },
};
