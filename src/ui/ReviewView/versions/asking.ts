import { Effect, Stream } from 'effect';
import { Subscription } from 'effect/ui';

import { lookNowAndThen } from '../../reload/changeWatch.ts';
import { Connections } from '../../reload/connections.ts';
import { ReviewMessage } from '../definition.ts';
import type { Ready } from '../definition.ts';
import { findSince } from '../host.ts';

/** Asks for newer changes, and for what was edited since an earlier load. */
export const askingOf = ({
  version,
  visible,
  since,
}: Pick<Ready, 'version' | 'visible' | 'since'>): readonly Subscription.Subscription<
  typeof ReviewMessage.Type,
  Connections
>[] => {
  const looks = Subscription.make('changes', version, () => {
    const look = Effect.gen(function* () {
      const connections = yield* Connections;
      const { findChanges } = yield* connections.at(version);

      return yield* findChanges();
    });

    return Stream.map(lookNowAndThen(look), (found) =>
      ReviewMessage.LookedAgain({ version, found }),
    );
  });

  const finds = Subscription.make('since', version, () => Stream.fromEffect(findSince(version)));

  return [...(visible ? [looks] : []), ...(since ? [] : [finds])];
};
