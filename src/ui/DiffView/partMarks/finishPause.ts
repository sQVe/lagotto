import { isPlainSpace } from '../spaceKey.ts';

/** Holds the review at a file that is finished, until the reader has seen it. */
export interface FinishPause {
  /** Says whether the review goes on, or the reader did something else meanwhile. */
  readonly wait: () => Promise<boolean>;
  /** Ends the pause early. Says whether there was one. */
  readonly end: (goesOn: boolean) => boolean;
}

/** Long enough to see the last change of a file turn quiet, before the file closes. */
export const pauseLength = 250;

const modifiers = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

/** Whether a key goes on with something else. A held Space repeats, and is not another press. */
const isOther = (event: KeyboardEvent) => !isPlainSpace(event) && !modifiers.has(event.key);

export const finishPause = (page: EventTarget, signal: AbortSignal): FinishPause => {
  let finish: ((goesOn: boolean) => void) | undefined;

  const end = (goesOn: boolean) => {
    const isWaiting = finish !== undefined;

    finish?.(goesOn);

    return isWaiting;
  };

  const stay = () => {
    end(false);
  };

  const stayOnKey = (event: Event) => {
    if (event instanceof KeyboardEvent && isOther(event)) {
      stay();
    }
  };

  return {
    end,
    wait: () =>
      new Promise((resolve) => {
        const over = new AbortController();

        const how = {
          capture: true,
          passive: true,
          signal: AbortSignal.any([signal, over.signal]),
        };

        const timer = setTimeout(() => {
          end(true);
        }, pauseLength);

        finish = (goesOn) => {
          finish = undefined;
          clearTimeout(timer);
          over.abort();
          resolve(goesOn);
        };

        signal.addEventListener('abort', stay, { signal: over.signal });
        page.addEventListener('wheel', stay, how);
        page.addEventListener('pointerdown', stay, how);
        page.addEventListener('keydown', stayOnKey, how);
      }),
  };
};
