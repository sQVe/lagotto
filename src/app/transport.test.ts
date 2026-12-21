import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect } from 'vitest';

import { portSocket } from './transport.ts';

it.effect('ignores repeated close and late data', () =>
  Effect.gen(function* () {
    const port = { start: () => {}, close: () => {}, postMessage: () => {} };

    const socket = yield* portSocket(port, (receive, close) => {
      close();
      close();
      receive(new Uint8Array([1]));
    });

    const reader = yield* socket.reader;
    const error = yield* Effect.flip(reader.pull);
    expect(error.reason).toMatchObject({ _tag: 'SocketCloseError' });
  }),
);
