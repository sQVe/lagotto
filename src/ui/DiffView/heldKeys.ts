import { commands } from '../commands.ts';
import { isForField } from './spaceKey.ts';

const moving = [
  commands.nextChange,
  commands.previousChange,
  commands.nextFile,
  commands.previousFile,
  commands.nextPlace,
  commands.previousPlace,
  commands.halfDown,
  commands.halfUp,
];

const paced = new Set<string>(moving.map(({ key }) => key));

/**
 * Takes a key that is held down only once the last step is on screen. Repeats can come faster than
 * the page draws, and would otherwise pile up and go on after the reader lets go.
 */
export const paceHeldKeys = (signal: AbortSignal): void => {
  let frame: number | undefined;

  const wait = () => {
    cancelAnimationFrame(frame ?? 0);

    // The browser draws right after the callback, before it takes another key.
    frame = requestAnimationFrame(() => {
      frame = undefined;
    });
  };

  globalThis.addEventListener(
    'keydown',
    (event) => {
      if (!paced.has(event.key.toLowerCase()) || isForField(event)) {
        return;
      }

      if (event.repeat && frame !== undefined) {
        event.preventDefault();
        event.stopImmediatePropagation();
      } else {
        wait();
      }
    },
    { signal, capture: true },
  );

  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame ?? 0);
  });
};
