import { resolve } from 'node:path';

import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Effect } from 'effect';
import type { MessagePortMain } from 'electron';
import { app, BrowserWindow, ipcMain } from 'electron';

import { host } from './host.ts';
import { portSocket } from './transport.ts';

const mainSocket = (port: MessagePortMain) =>
  portSocket(port, (receive, close) => {
    port.on('message', (message) => {
      if (message.data instanceof Uint8Array) {
        receive(message.data);
      }
    });

    port.on('close', close);
  });

const main = Effect.gen(function* () {
  const root = yield* Config.String('LAGOTTO_REPO');
  const url = yield* Config.String('LAGOTTO_URL');
  const connect = yield* host(root);

  app.setPath('userData', resolve('.lagotto-dev/userData'));
  yield* Effect.promise(() => app.whenReady());

  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    backgroundColor: '#111722',
    icon: resolve('assets/icons/lagotto-256.png'),
    webPreferences: {
      preload: resolve('.lagotto-dev/preload.cjs'),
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

  window.removeMenu();
  yield* Effect.promise(() => window.loadURL(url));

  yield* Effect.callback<undefined>((resume) => {
    window.once('closed', () => {
      resume(Effect.undefined);
    });
  });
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
