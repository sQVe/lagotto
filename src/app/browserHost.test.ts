import { request } from 'node:http';

import { it } from '@effect/vitest';
import { Effect } from 'effect';
import { expect } from 'vitest';

import { serveBrowser } from './browserHost.ts';

const upgrade = (url: string, path: string, protocol: string) =>
  Effect.callback<number | 'closed'>((resume) => {
    const outgoing = request(url + path, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Protocol': protocol,
      },
    });

    outgoing.on('response', (response) => {
      resume(Effect.succeed(response.statusCode ?? 0));
    });

    outgoing.on('upgrade', (response, socket) => {
      socket.destroy();
      resume(Effect.succeed(response.statusCode ?? 0));
    });

    outgoing.on('error', () => {
      resume(Effect.succeed('closed'));
    });

    outgoing.end();
  });

it.live(
  'rejects an upgrade that neither review nor HMR claims',
  () =>
    Effect.gen(function* () {
      const server = yield* serveBrowser(() => {}, 0, { prebundle: false });

      const other = yield* upgrade(server.url, '/other', 'chat').pipe(Effect.timeout('2 seconds'));

      const offPath = yield* upgrade(server.url, '/other', 'vite-hmr').pipe(
        Effect.timeout('2 seconds'),
      );

      expect([other, offPath]).toEqual([400, 400]);
    }).pipe(Effect.scoped),
  15000,
);

it.live(
  'rejects unclaimed upgrades without a review connection',
  () =>
    Effect.gen(function* () {
      const server = yield* serveBrowser(undefined, 0, { prebundle: false });

      const review = yield* upgrade(server.url, '/review', 'chat').pipe(
        Effect.timeout('2 seconds'),
      );

      expect(review).toBe(400);
    }).pipe(Effect.scoped),
  15000,
);

it.live(
  'leaves HMR upgrades to Vite',
  () =>
    Effect.gen(function* () {
      const server = yield* serveBrowser(() => {}, 0, { prebundle: false });

      const result = yield* upgrade(server.url, '/', 'vite-hmr').pipe(Effect.timeout('2 seconds'));

      expect(result).toBe(101);
    }).pipe(Effect.scoped),
  15000,
);
