import { Effect, Fiber, Layer, Schedule } from 'effect';
import { Socket } from 'effect/socket';
import { BrowserHost } from 'effect/ui/html';

import { watchTerminalKeys } from '../kit/keyboard/terminalKeys.ts';
import { Connections } from '../ui/reload/connections.ts';
import { dropsFolder, pageCloses, ReviewView } from '../ui/ReviewView/ReviewView.ts';
import { watchPointing } from './pointing.ts';
import { clientProtocol, messageSocket } from './transport.ts';

const desktopSocket = Layer.suspend(() => {
  const channel = new MessageChannel();

  window.postMessage('lagotto:connect', location.origin, [channel.port2]);

  return Layer.effect(Socket.Socket, messageSocket(channel.port1));
});

const browserSocket = Socket.layerWebSocket('ws://' + location.host + '/review').pipe(
  Layer.provide(Socket.layerWebSocketConstructorGlobal),
);

const isDesktop = location.search === '?desktop';
const socket = isDesktop ? desktopSocket : browserSocket;
const protocol = clientProtocol.pipe(Layer.provide(socket));
const app = document.getElementById('app');

if (!app) {
  throw new Error('Missing app container');
}

watchPointing();
watchTerminalKeys();

declare global {
  interface Window {
    /** Only the desktop app can say where a dropped folder is, or gets one from another program. */
    readonly lagotto?: {
      readonly dropFolder: (file: File) => Promise<unknown>;
      /** Waits until another program sends a folder. */
      readonly nextFolder: () => Promise<unknown>;
    };
  }
}

/** Whether the page took the folder, which it cannot before it is drawn. */
const openFolder = (detail: unknown) =>
  !document.dispatchEvent(new CustomEvent(dropsFolder, { detail, cancelable: true }));

const openDropped = async (file: File) => {
  openFolder(await globalThis.window.lagotto?.dropFolder(file));
};

const openSent = Effect.gen(function* () {
  const folder = yield* Effect.tryPromise(async () => globalThis.window.lagotto?.nextFolder());

  // Only the desktop app gives one.
  if (typeof folder !== 'string') {
    return false;
  }

  return yield* Effect.sync(() => openFolder(folder)).pipe(
    Effect.repeat({ until: (isTaken) => isTaken, schedule: Schedule.spaced('50 millis') }),
  );
}).pipe(Effect.repeat({ while: (goesOn) => goesOn }), Effect.ignore);

// The browser would open a file that is dropped beside a comment, in place of the review.
for (const type of ['dragover', 'drop'] as const) {
  document.addEventListener(type, (event) => {
    if (!event.defaultPrevented && event.dataTransfer?.types.includes('Files') === true) {
      event.dataTransfer.dropEffect = isDesktop ? 'copy' : 'none';
      event.preventDefault();

      const [file] = event.dataTransfer.files;

      if (type === 'drop' && file) {
        openDropped(file).catch(() => undefined);
      }
    }
  });
}

const main = BrowserHost.mount(ReviewView, { picksFolders: isDesktop }, app).pipe(
  Layer.provide(Connections.layer(protocol)),
  Layer.launch,
  Effect.tapCause(Effect.logError),
);

const fiber = Effect.runFork(main);

Effect.runFork(openSent);

window.addEventListener('pagehide', () => {
  // The last text has to be sent before the connection closes.
  document.dispatchEvent(new CustomEvent(pageCloses));
  Effect.runFork(Fiber.interrupt(fiber));
});

// A page restored from the back-forward cache keeps the interrupted fiber, so start over.
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    location.reload();
  }
});
