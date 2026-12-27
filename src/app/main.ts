import { resolve as resolvePath } from 'node:path';

import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Effect, Option, Schema } from 'effect';
import type { IpcMainEvent, MessagePortMain } from 'electron';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme } from 'electron';

import { rowHeights } from '../kit/style/rowHeights.ts';
import { savedFolders } from './dataFolder.ts';
import { host } from './host.ts';
import { portSocket } from './transport.ts';

const mainSocket = (port: MessagePortMain) =>
  portSocket(port, (receive, close) => {
    port.on('message', (message) => {
      receive(message.data);
    });

    port.on('close', close);
  });

const Frame = Schema.Struct({
  surface: Schema.String,
  header: Schema.String,
  text: Schema.String,
});

const decodeFrame = Schema.decodeUnknownSync(Frame);

const readFrame = `(() => {
  const style = getComputedStyle(document.documentElement);

  return {
    surface: style.backgroundColor,
    header: style.getPropertyValue('--color-surface-sidebar').trim(),
    text: style.color,
  };
})()`;

let released = false;

const main = Effect.gen(function* () {
  const root = Option.getOrUndefined(yield* Config.option(Config.String('LAGOTTO_REPO')));
  const url = yield* Config.String('LAGOTTO_URL');
  // A run for one folder is for a check, and must not change where the reader left Lagotto.
  const isTrial = root !== undefined;
  const dropped = new Set<string>();

  const connect = yield* host(root, yield* savedFolders, isTrial, {
    pick: Effect.promise(async () => {
      const { filePaths } = await dialog.showOpenDialog(window, {
        title: 'Open project',
        buttonLabel: 'Open',
        properties: ['openDirectory'],
      });

      return filePaths[0];
    }),
    isDropped: (folder) => dropped.has(folder),
  });

  app.setPath('userData', resolvePath('.lagotto-dev/userData'));
  yield* Effect.promise(() => app.whenReady());

  const window = new BrowserWindow({
    name: 'main',
    windowStatePersistence: !isTrial,
    width: 1280,
    height: 840,
    show: false,
    titleBarStyle: 'hidden',
    titleBarOverlay: { height: rowHeights.windowHeader },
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

  const isFromPage = ({ senderFrame }: Pick<IpcMainEvent, 'senderFrame'>) =>
    senderFrame === window.webContents.mainFrame && senderFrame.url === url;

  ipcMain.on('review', (event) => {
    const [port] = event.ports;

    if (port && isFromPage(event)) {
      connect(mainSocket(port));
    }
  });

  ipcMain.handle('dropFolder', (event, folder: unknown) => {
    if (!isFromPage(event) || typeof folder !== 'string' || folder === '') {
      return undefined;
    }

    dropped.add(folder);

    return folder;
  });

  // Electron quits once the window closes. Wait for running saves and the temporary files first.
  app.on('will-quit', (event) => {
    if (!released) {
      event.preventDefault();
    }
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

    // The page owns the colors, and the window works without them.
    const matchPage = () => {
      window.webContents
        .executeJavaScript(readFrame)
        .then((values: unknown) => {
          const { surface, header, text } = decodeFrame(values);

          if (window.isDestroyed()) {
            return;
          }

          window.setBackgroundColor(surface);

          if (process.platform !== 'darwin') {
            window.setTitleBarOverlay({
              color: header,
              symbolColor: text,
              height: rowHeights.windowHeader,
            });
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
      released = true;
      app.quit();
    }),
  ),
);

NodeRuntime.runMain(main);
