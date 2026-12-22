import { resolve as resolvePath } from 'node:path';

import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Effect } from 'effect';
import type { MessagePortMain } from 'electron';
import { app, BrowserWindow, ipcMain, nativeTheme } from 'electron';

import { host } from './host.ts';
import { portSocket } from './transport.ts';

const mainSocket = (port: MessagePortMain) =>
  portSocket(port, (receive, close) => {
    port.on('message', (message) => {
      receive(message.data);
    });

    port.on('close', close);
  });

const main = Effect.gen(function* () {
  const root = yield* Config.String('LAGOTTO_REPO');
  const url = yield* Config.String('LAGOTTO_URL');
  const connect = yield* host(root);

  app.setPath('userData', resolvePath('.lagotto-dev/userData'));
  yield* Effect.promise(() => app.whenReady());

  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    show: false,
    icon: resolvePath('assets/icons/lagotto-256.png'),
    webPreferences: {
      preload: resolvePath('.lagotto-dev/preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  window.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  ipcMain.on('review', (event) => {
    const [port] = event.ports;

    if (
      !port ||
      event.senderFrame !== window.webContents.mainFrame ||
      event.senderFrame.url !== url
    ) {
      return;
    }

    connect(mainSocket(port));
  });

  let closing = false;

  window.once('close', () => {
    closing = true;
  });

  const closed = new Promise<void>((resolve) => {
    window.once('closed', () => {
      resolve();
    });
  });

  window.removeMenu();

  const loaded = yield* Effect.promise(() =>
    window.loadURL(url).then(
      () => true,
      (error: unknown) => {
        if (!closing) {
          throw error;
        }

        return false;
      },
    ),
  );

  if (loaded && !window.isDestroyed()) {
    window.show();

    // The background only shows while resizing, so the window works without it.
    const matchPage = () => {
      window.webContents
        .executeJavaScript('getComputedStyle(document.documentElement).backgroundColor')
        .then((surface: unknown) => {
          if (!window.isDestroyed()) {
            window.setBackgroundColor(String(surface));
          }
        })
        .catch(() => undefined);
    };

    matchPage();
    nativeTheme.on('updated', matchPage);

    window.once('close', () => {
      nativeTheme.off('updated', matchPage);
    });
  }

  yield* Effect.promise(() => closed);
}).pipe(
  Effect.scoped,
  Effect.provide(NodeServices.layer),
  Effect.ensuring(
    Effect.sync(() => {
      app.quit();
    }),
  ),
);

NodeRuntime.runMain(main);
