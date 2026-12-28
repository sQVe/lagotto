import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Effect, Layer, Option, Runtime, Schema } from 'effect';
import { FetchHttpClient } from 'effect/http';
import type { MessagePortMain } from 'electron';

import { makeT3 } from '../core/t3/t3.ts';
import { savedFolders } from './dataFolder.ts';
import { host } from './host.ts';
import { HostRequest } from './hostMessages.ts';
import type { HostQuestion } from './hostMessages.ts';
import { portSocket } from './transport.ts';

const decodeRequest = Schema.decodeUnknownSync(HostRequest);

const mainSocket = (port: MessagePortMain) =>
  portSocket(port, (receive, close) => {
    port.on('message', (message) => {
      receive(message.data);
    });

    port.on('close', close);
  });

const main = Effect.gen(function* () {
  const root = Option.getOrUndefined(yield* Config.option(Config.String('LAGOTTO_REPO')));
  const port = process.parentPort;
  const waiting = new Map<number, (folder: string | undefined) => void>();
  let asked = 0;

  const ask = (questionOf: (id: number) => typeof HostQuestion.Type) =>
    Effect.callback<string | undefined>((resume) => {
      const id = asked++;

      waiting.set(id, (folder) => {
        resume(Effect.succeed(folder));
      });

      port.postMessage(questionOf(id));
    });

  const folders = yield* savedFolders;
  const t3 = yield* makeT3(folders.data);

  // A run for one folder is for a check, and must not change where the reader left Lagotto.
  const connect = yield* host(
    root,
    folders,
    root !== undefined,
    {
      pick: ask((id) => ({ kind: 'pick', id })),
      isDropped: (folder) =>
        Effect.map(
          ask((id) => ({ kind: 'dropped', id, folder })),
          (found) => found !== undefined,
        ),
    },
    t3,
  );

  yield* Effect.callback((resume: (closed: Effect.Effect<void>) => void) => {
    // Requests wait in the port until there is a listener.
    port.on('message', ({ data, ports: [page] }) => {
      const request = decodeRequest(data);

      if (request.kind === 'close') {
        resume(Effect.void);
      } else if (request.kind === 'answer') {
        waiting.get(request.id)?.(request.folder);
        waiting.delete(request.id);
      } else if (page) {
        connect(mainSocket(page));
      }
    });
  });
}).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeServices.layer, FetchHttpClient.layer)));

NodeRuntime.runMain(main, {
  // The port to the window would keep the process alive.
  teardown: (exit) => {
    Runtime.defaultTeardown(exit, (code) => process.exit(code));
  },
});
