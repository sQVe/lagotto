import { Schema } from 'effect';

/**
 * Whether Lagotto can read the threads of T3. It was never connected when that is `missing` here or
 * `off`. After that, T3 has `stopped`, or the sign-in is `on` or has `ended`.
 */
export const T3State = Schema.Literals(['missing', 'off', 'stopped', 'on', 'ended']);

export type T3State = typeof T3State.Type;

export const FoundT3 = Schema.Struct({
  state: T3State,
  /** Why the saved connection does not count. */
  problem: Schema.optionalKey(Schema.String),
});
