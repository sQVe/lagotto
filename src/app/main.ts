import { join, resolve as resolvePath } from 'node:path';

import { NodeRuntime, NodeServices } from '@effect/platform-node';
import { Config, Effect, Option, Schema } from 'effect';
import type { IpcMainEvent, MessagePortMain } from 'electron';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, utilityProcess } from 'electron';

import { rowHeights } from '../kit/style/rowHeights.ts';
import { allowBuiltPage, serveBuiltPage } from './desktop/builtPage.ts';
import { pageUrl } from './desktop/pageFile.ts';
import { takeFolder } from './desktop/sentFolder.ts';
import { HostQuestion } from './hostMessages.ts';
import type { HostRequest } from './hostMessages.ts';
import { textFieldMenu } from './textFieldMenu.ts';

/**
 * How long to wait between two looks for a folder that another program left, in milliseconds. Linux
 * can run out of watches for files, so a watch could miss it.
 */
const betweenLooks = 500;

const decodeQuestion = Schema.decodeUnknownSync(HostQuestion);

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

/** Starts the host in its own process, because each start of Git holds up the one that it is in. */
const startHost = Effect.acquireRelease(
  Effect.sync(() => {
    const child = utilityProcess.fork(join(import.meta.dirname, 'hostProcess.mjs'), [], {
      serviceName: 'Lagotto host',
    });

    const ended = new Promise<number>((resolve) => {
      child.once('exit', resolve);
    });

    const send = (request: typeof HostRequest.Type, ports?: MessagePortMain[]) => {
      child.postMessage(request, ports);
    };

    return { child, ended, send };
  }),
  // It first waits for running saves and removes its temporary files.
  ({ ended, send }) =>
    Effect.promise(() => {
      send({ kind: 'close' });

      return ended;
    }),
);

allowBuiltPage();

let released = false;

const main = Effect.gen(function* () {
  const root = Option.getOrUndefined(yield* Config.option(Config.String('LAGOTTO_REPO')));
  // Only a development server names one.
  const served = Option.getOrUndefined(yield* Config.option(Config.String('LAGOTTO_URL')));
  const url = served ?? pageUrl;
  // A run for one folder is for a check, and must not change where the reader left Lagotto.
  const isTrial = root !== undefined;
  const dropped = new Set<string>();

  const runFolder = resolvePath('.lagotto-dev');

  app.setPath('userData', join(runFolder, 'userData'));
  yield* Effect.promise(() => app.whenReady());

  if (served === undefined) {
    serveBuiltPage(join(import.meta.dirname, 'page'));
  }

  const { child, ended, send } = yield* startHost;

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
      preload: join(import.meta.dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const pickFolder = async () => {
    const { filePaths } = await dialog.showOpenDialog(window, {
      title: 'Open project',
      buttonLabel: 'Open',
      properties: ['openDirectory'],
    });

    return filePaths[0];
  };

  child.on('message', (message: unknown) => {
    const question = decodeQuestion(message);
    const { id } = question;

    if (question.kind === 'dropped') {
      // Another repository can take its place later, so it counts once.
      const folder = dropped.delete(question.folder) ? question.folder : undefined;

      send({ kind: 'answer', id, folder });

      return;
    }

    const answer = (folder?: string) => {
      send({ kind: 'answer', id, folder });
    };

    // Without an answer, the page would wait for ever.
    pickFolder()
      .then(answer)
      .catch(() => {
        answer();
      });
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  window.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  // The page draws its own menus and then stops the event, so this never comes on top of one.
  window.webContents.on('context-menu', (_event, field) => {
    const items = textFieldMenu(field, (word) => {
      window.webContents.replaceMisspelling(word);
    });

    if (items.length > 0) {
      Menu.buildFromTemplate([...items]).popup({ window, x: field.x, y: field.y });
    }
  });

  const isFromPage = ({ senderFrame }: Pick<IpcMainEvent, 'senderFrame'>) =>
    senderFrame === window.webContents.mainFrame && senderFrame.url === url;

  ipcMain.on('review', (event) => {
    const [port] = event.ports;

    if (port && isFromPage(event)) {
      send({ kind: 'connect' }, [port]);
    }
  });

  ipcMain.handle('dropFolder', (event, folder: unknown) => {
    if (!isFromPage(event) || typeof folder !== 'string' || folder === '') {
      return undefined;
    }

    dropped.add(folder);

    return folder;
  });

  let answerPage: ((folder: string) => void) | undefined;

  /** Another program can leave a folder at any time, so it waits until the page asks for one. */
  const passFolder = () => {
    const folder = answerPage && takeFolder(runFolder);

    if (folder === undefined) {
      return;
    }

    dropped.add(folder);
    answerPage?.(folder);
    answerPage = undefined;

    if (window.isMinimized()) {
      window.restore();
    }

    window.show();
    window.focus();
  };

  ipcMain.handle('nextFolder', (event) => {
    if (!isFromPage(event)) {
      return undefined;
    }

    return new Promise<string>((resolve) => {
      answerPage = resolve;
      passFolder();
    });
  });

  const forgetPage = () => {
    answerPage = undefined;
  };

  // A page that reloads or closes no longer hears the answer.
  window.webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
    if (isMainFrame && !isSameDocument) {
      forgetPage();
    }
  });

  window.once('close', forgetPage);

  yield* Effect.acquireRelease(
    Effect.sync(() => setInterval(passFolder, betweenLooks)),
    (looking) =>
      Effect.sync(() => {
        clearInterval(looking);
      }),
  );

  // Electron quits once the window closes. Wait for the host to end first.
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

  const hostEnded = Effect.flatMap(
    Effect.promise(() => ended),
    (code) => Effect.die(new Error('The host ended with code ' + String(code) + '.')),
  );

  yield* Effect.raceFirst(
    Effect.promise(() => closed),
    hostEnded,
  );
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
