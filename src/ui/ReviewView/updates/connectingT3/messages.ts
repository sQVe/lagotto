import { Schema } from 'effect';

import { FoundT3, T3State } from '../../../../core/t3/work.ts';

/** What happens with the connection to T3. */
export const t3Messages = {
  FoundT3: FoundT3.fields,
  /** The code from T3 that connects Lagotto to it. */
  TypedT3Code: { code: Schema.String },
  PressedConnectT3: {},
  /** T3 took the code or forgot the connection, or it went wrong. */
  AnsweredT3: {
    state: Schema.optionalKey(T3State),
    problem: Schema.optionalKey(Schema.String),
  },
  PressedDisconnectT3: {},
  /** The reader went to a branch in Lagotto while it follows T3. */
  WentByHand: { at: Schema.Finite },
  /** The code from T3 that lets Lagotto follow it. */
  TypedFollowCode: { code: Schema.String },
  /** The reader wants the branch of the thread that is open in T3 from the computer that has it. */
  TookOffer: {},
  TurnedFollow: { isOn: Schema.Boolean },
  AnsweredFollow: {
    isOn: Schema.optionalKey(Schema.Boolean),
    problem: Schema.optionalKey(Schema.String),
  },
};
