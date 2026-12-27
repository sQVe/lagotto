import { createServer as createHttpServer } from 'node:http';
import type { Server } from 'node:http';

import { Effect, FileSystem, Schema } from 'effect';
import type { Scope } from 'effect';
import { Socket } from 'effect/socket';
import { createServer } from 'vite-plus';
import { WebSocketServer } from 'ws';

import type { Connect } from './host.ts';

export class DevError extends Schema.TaggedError<DevError, { readonly brand: unique symbol }>()(
  'DevError',
  { message: Schema.String },
) {}

const redirect = 302;
const viteProtocols = new Set(['vite-hmr', 'vite-ping']);

const attach = (server: Server, url: string, connect: Connect | undefined) => {
  const sockets = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/review' || !connect) {
      // Vite's HMR listener claims only its protocols on the base path and leaves other upgrades open.
      const protocol = request.headers['sec-websocket-protocol'] ?? '';
      const path = new URL('http://localhost' + (request.url ?? '/')).pathname;

      if (!viteProtocols.has(protocol) || path !== '/') {
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      }

      return;
    }

    if (request.headers.origin !== url || request.headers.host !== new URL(url).host) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');

      return;
    }

    sockets.handleUpgrade(request, socket, head, (connection) => {
      // Effect resumes the connection after installing its reader.
      connection.pause();
      connect(Socket.fromWebSocket(Effect.succeed(connection), { disableReconnects: true }));
    });
  });

  return () => {
    for (const client of sockets.clients) {
      client.terminate();
    }

    sockets.close();
  };
};

const listen = Effect.fn('listen')(function* (port: number) {
  const server = yield* Effect.acquireRelease(
    Effect.sync(() => createHttpServer()),
    (listener) =>
      Effect.sync(() => {
        listener.close();
        listener.closeAllConnections();
      }),
  );

  yield* Effect.callback<undefined, DevError>((resume) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      resume(Effect.fail(new DevError({ message: error.code ?? error.message })));
    });

    server.listen(port, '127.0.0.1', () => {
      resume(Effect.undefined);
    });
  });

  const address = server.address();

  if (address === null || typeof address === 'string') {
    return yield* Effect.die('Missing dev address');
  }

  return { server, port: address.port };
});

/** Only one running server may use a `cache` name. Without a name, nothing stays on disk. */
export const serveBrowser = Effect.fn('serveBrowser')(function* (
  connect: Connect | undefined,
  requestedPort: number,
  options: { branch?: string; cache?: string },
): Effect.fn.Return<{ url: string; port: number }, DevError, FileSystem.FileSystem | Scope.Scope> {
  const files = yield* FileSystem.FileSystem;
  const { server, port } = yield* listen(requestedPort);
  const url = 'http://127.0.0.1:' + port;
  const title = (options.branch ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;');

  const cacheDir = 'node_modules/.vite/' + (options.cache ?? 'temporary-' + port);

  if (options.cache === undefined) {
    yield* Effect.addFinalizer(() =>
      files.remove(cacheDir, { recursive: true, force: true }).pipe(Effect.ignore({ log: true })),
    );
  }

  const vite = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        createServer({
          cacheDir,
          // Vite can still write its bundles after close resolves, so a short-lived server turns them off.
          ...(options.cache === undefined && { optimizeDeps: { noDiscovery: true, include: [] } }),
          server: {
            host: '127.0.0.1',
            port,
            middlewareMode: true,
            hmr: { server },
            open: false,
            cors: false,
            fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.lagotto-dev/**'] },
          },
          plugins: [
            {
              name: 'stay',
              // A reload would cut off a comment, and its next letters would run hotkeys.
              hotUpdate: () => [],
            },
            {
              name: 'worktree',
              transformIndexHtml: (html: string) =>
                title.length === 0
                  ? html
                  : html.replace('<title>Lagotto', () => '<title>Lagotto · ' + title),
            },
          ],
        }),
      catch: (error) => new DevError({ message: String(error) }),
    }),
    (instance) => Effect.promise(() => instance.close()),
  );

  server.on('request', (request, response) => {
    if (request.headers.host === 'localhost:' + port) {
      response.writeHead(redirect, { Location: url + '/' });
      response.end();

      return;
    }

    vite.middlewares(request, response);
  });

  const close = attach(server, url, connect);

  yield* Effect.addFinalizer(() => Effect.sync(close));

  return { url, port };
});
