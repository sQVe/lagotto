import { resolve as resolvePath } from 'node:path';

import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Effect, Option, Queue, Schema, Stream } from 'effect';
import type { IpcMainEvent, MessagePortMain } from 'electron';
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, screen } from 'electron';

import { savedPlaces } from '../core/places.ts';
import { rowHeights } from '../kit/style/rowHeights.ts';
import { savedFolders } from './dataFolder.ts';
import { host } from './host.ts';
import { portSocket } from './transport.ts';
import { frameOf, frameOn } from './windowFrame.ts';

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

  const folders = yield* savedFolders;
  const places = savedPlaces(folders.data, isTrial);

  const connect = yield* host(root, folders, isTrial, {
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

  const left = yield* places.window;
  const screens = screen.getAllDisplays().map(({ workArea }) => workArea);

  // Electron sets this itself when the reader does not.
  const isWayland = app.commandLine.getSwitchValue('ozone-platform') === 'wayland';
  const asked = frameOn(left, screens, !isWayland);

  const window = new BrowserWindow({
    ...asked,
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

  const readWindow = frameOf(window, asked, left?.isMaximized === true, () =>
    screen.getAllDisplays().flatMap(({ bounds, workArea }) => [bounds, workArea]),
  );

  const moves = yield* Queue.unbounded<undefined>();
  let leaving = readWindow();

  const noteFrame = () => {
    Queue.offerUnsafe(moves, undefined);
  };

  // A size that comes from the system also counts, because the reader sees no difference.
  window.on('resize', noteFrame);
  window.on('move', noteFrame);
  window.on('maximize', noteFrame);
  window.on('unmaximize', noteFrame);

  yield* Stream.fromQueue(moves).pipe(
    Stream.debounce('500 millis'),
    Stream.runForEach(() => places.leaveWindow(readWindow())),
    Effect.forkScoped,
  );

  window.once('close', () => {
    closing = true;
    // The last move can be from just before.
    leaving = readWindow();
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
    if (left?.isMaximized === true) {
      window.maximize();
    }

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

  yield* places.leaveWindow(leaving);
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
