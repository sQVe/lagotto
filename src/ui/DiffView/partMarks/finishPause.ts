import { isPlainSpace } from '../spaceKey.ts';

/** Holds the review at a file that is finished, until the reader has seen it. */
export interface FinishPause {
  /** Says whether the review goes on, or the reader did something else meanwhile. */
  readonly wait: () => Promise<boolean>;
  /**
   * Takes a press of Space, which ends the pause early. Says whether the press was for going on. It
   * is too when the review went on by itself just before it.
   */
  readonly press: () => boolean;
}

/** Long enough to see the last change of a file turn quiet, before the file closes. */
export const pauseLength = 250;

/** Nobody can see the next file and press a key for it in less time. */
export const reactionTime = 200;

const modifiers = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']);

/** Whether a key goes on with something else. A held Space repeats, and is not another press. */
const isOther = (event: KeyboardEvent) => !isPlainSpace(event) && !modifiers.has(event.key);

export const finishPause = (page: EventTarget, signal: AbortSignal): FinishPause => {
  /** Ends the pause, or the time after it in which a press is still for going on. */
  let end: ((goesOn: boolean) => void) | undefined;

  const stay = () => {
    end?.(false);
  };

  const stayOnKey = (event: Event) => {
    if (event instanceof KeyboardEvent && isOther(event)) {
      stay();
    }
  };

  return {
    press(): boolean {
      const isWaiting = end !== undefined;

      end?.(true);

      return isWaiting;
    },
    wait: () =>
      new Promise((resolve) => {
        stay();

        if (signal.aborted) {
          resolve(false);

          return;
        }

        const over = new AbortController();

        const how = {
          capture: true,
          passive: true,
          signal: AbortSignal.any([signal, over.signal]),
        };

        const finish = (goesOn: boolean) => {
          end = undefined;
          clearTimeout(timer);
          over.abort();
          resolve(goesOn);
        };

        let timer = setTimeout(() => {
          resolve(true);

          timer = setTimeout(() => {
            finish(true);
          }, reactionTime);
        }, pauseLength);

        end = finish;
        signal.addEventListener('abort', stay, { signal: over.signal });
        page.addEventListener('wheel', stay, how);
        page.addEventListener('pointerdown', stay, how);
        page.addEventListener('keydown', stayOnKey, how);
      }),
  };
};
