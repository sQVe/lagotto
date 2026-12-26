import { it } from '@effect/vitest';
import { Effect, Exit, Fiber, Layer, Schema } from 'effect';
import { Rpc, RpcClient, RpcGroup, RpcMessage } from 'effect/rpc';
import { Socket } from 'effect/socket';
import { TestClock } from 'effect/testing';
import { expect } from 'vitest';

import { clientProtocol, portSocket } from './transport.ts';

const port = { start: () => {}, close: () => {}, postMessage: () => {} };

const Questions = RpcGroup.make(Rpc.make('Ask', { success: Schema.String }));

/** A question to a host that does nothing until the test answers or closes for it. */
const ask = Effect.fn('ask')(function* () {
  const answers: (() => void)[] = [];
  const closers: (() => void)[] = [];
  const requestId = RpcMessage.RequestId('1');

  const socket = portSocket(port, (receive, close) => {
    const exit = { _tag: 'Success', value: 'Still here' };
    const answer = JSON.stringify({ _tag: 'Exit', requestId, exit });

    answers.push(() => {
      receive(new TextEncoder().encode(answer));
    });

    closers.push(close);
  });

  const transport = clientProtocol.pipe(Layer.provide(Layer.effect(Socket.Socket, socket)));
  const context = yield* Layer.build(transport);

  const client = yield* RpcClient.make(Questions, { generateRequestId: () => requestId }).pipe(
    Effect.provideContext(context),
  );

  return { asked: yield* Effect.forkChild(client.Ask()), answers, closers };
});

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

it.effect('reads the answer of a host that stood still for a minute', () =>
  Effect.gen(function* () {
    const { asked, answers } = yield* ask();

    // Moved in one step, the clock would run past timers that the client starts on the way.
    yield* TestClock.adjust('1 second').pipe(Effect.repeat({ times: 60 }));

    for (const answer of answers) {
      answer();
    }

    expect(yield* Fiber.await(asked)).toEqual(Exit.succeed('Still here'));
  }).pipe(Effect.scoped),
);

it.effect('stops waiting for an answer when the host closes the port', () =>
  Effect.gen(function* () {
    const { asked, closers } = yield* ask();

    yield* Effect.yieldNow;

    for (const close of closers) {
      close();
    }

    const error = yield* Effect.flip(Fiber.join(asked));
    expect(error.reason).toMatchObject({ _tag: 'SocketCloseError' });
  }).pipe(Effect.scoped),
);
