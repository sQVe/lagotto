import { Effect, Option, Stream, Struct } from 'effect';
import { Subscription } from 'effect/ui';

import type { PushedBranch, Work } from '../../../core/t3/work.ts';
import { awayOn } from '../../branchWork/branchWork.ts';
import { Connections } from '../../reload/connections.ts';
import { ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';

/** Where else the branch on screen is worked on, when nobody works on it here. */
export const elsewhereOf = ({
  review: { repository, folder, branch: name },
  work,
}: Pick<Ready, 'review' | 'work'>): Work['elsewhere'] => awayOn(work, { repository, folder, name });

/** What a load can take in, while nobody works on the branch here. */
export const pushedNow = (model: Ready): Ready['pushed'] => {
  const { pushed, newer } = model;
  const elsewhere = elsewhereOf(model);
  // Another branch is checked out by now.
  const isOther = newer?.branch !== undefined;

  // The work can go on elsewhere, with another remote that was not asked yet.
  return isOther || !pushed || elsewhere?.remote !== pushed.remote
    ? undefined
    : { ...pushed, computer: elsewhere.computer };
};

/** What a load has to take in first, unless it goes to another review or base. */
export const pushedToTake = (model: Ready): { readonly pushed?: PushedBranch } => {
  const { folder, base } = model.load;
  const pushed = pushedNow(model);

  return pushed === undefined || folder !== undefined || base !== undefined
    ? {}
    : { pushed: Struct.pick(pushed, ['branch', 'remote']) };
};

/** What is still not here after a load. */
export const pushedAfter = (
  { pushed }: Pick<Ready, 'pushed'>,
  notTaken: string | undefined,
): Ready['pushed'] => (notTaken === undefined ? undefined : pushed);

/** Asks the remote once for each load, and again when the work elsewhere starts, stops or waits. */
export const askingPushed = (
  model: Ready,
): readonly Subscription.Subscription<typeof ReviewMessage.Type, Connections>[] => {
  const { version, visible, work } = model;
  const elsewhere = elsewhereOf(model);

  if (elsewhere === undefined || !visible) {
    return [];
  }

  const { repository, computer, branch, remote } = elsewhere;

  const states = work
    .filter((one) => one.elsewhere?.repository === repository && one.elsewhere.branch === branch)
    .map(({ state }) => state);

  const asks = Subscription.make(
    'pushed',
    [version, computer, remote, branch, ...states].join('\n'),
    () => {
      const ask = Effect.gen(function* () {
        const connections = yield* Connections;
        const { findPushed } = yield* connections.at(version);
        const commit = yield* findPushed({ branch, remote });

        const pushed = commit === null ? null : { computer, branch, remote, commit };

        return ReviewMessage.FoundPushed({ version, pushed });
      });

      // Without the remote, the reader can still see what is here.
      return Stream.fromEffect(Effect.option(ask)).pipe(
        Stream.flatMap((found) =>
          Option.isSome(found) ? Stream.succeed(found.value) : Stream.empty,
        ),
      );
    },
  );

  return [asks];
};
