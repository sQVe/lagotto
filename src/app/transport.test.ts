import { it } from '@effect/vitest';
import { Effect, Fiber } from 'effect';
import { expect } from 'vitest';

import { portSocket } from './transport.ts';

const port = { start: () => {}, close: () => {}, postMessage: () => {} };

it.effect('ignores repeated close and late data', () =>
  Effect.gen(function* () {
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

it.effect('delivers data queued before close', () =>
  Effect.gen(function* () {
    const socket = yield* portSocket(port, (receive, close) => {
      receive(new Uint8Array([1]));
      close();
    });

    const reader = yield* socket.reader;
    expect(yield* reader.pull).toEqual([new Uint8Array([1])]);
    const error = yield* Effect.flip(reader.pull);
    expect(error.reason).toMatchObject({ _tag: 'SocketCloseError' });
  }),
);

it.effect('settles a pending read when the port closes', () =>
  Effect.gen(function* () {
    const closers: (() => void)[] = [];

    const socket = yield* portSocket(port, (_receive, close) => {
      closers.push(close);
    });

    const reader = yield* socket.reader;
    const read = yield* Effect.forkChild(Effect.flip(reader.pull));
    yield* Effect.yieldNow;

    for (const close of closers) {
      close();
    }

    const error = yield* Fiber.join(read);
    expect(error.reason).toMatchObject({ _tag: 'SocketCloseError' });
  }),
);

it.effect('skips frames that are not bytes', () =>
  Effect.gen(function* () {
    const socket = yield* portSocket(port, (receive, close) => {
      receive('text');
      receive(new Uint8Array([2]));
      close();
    });

    const reader = yield* socket.reader;
    expect(yield* reader.pull).toEqual([new Uint8Array([2])]);
  }),
);
