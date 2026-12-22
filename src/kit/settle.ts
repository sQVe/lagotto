const pause = 200;

/**
 * Runs an action once a size has stopped changing. A drag can pause halfway, so it also waits until
 * the pointer is let go.
 */
export const afterResize = (
  input: EventTarget,
  signal: AbortSignal,
  action: () => void,
): (() => void) => {
  let held = false;
  let waiting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wait = () => {
    clearTimeout(timer);

    if (waiting && !held) {
      timer = setTimeout(() => {
        waiting = false;
        action();
      }, pause);
    }
  };

  const hold = (next: boolean) => (event: Event) => {
    if (!('button' in event) || event.button === 0) {
      held = next;
      wait();
    }
  };

  input.addEventListener('pointerdown', hold(true), { signal, capture: true });
  input.addEventListener('pointerup', hold(false), { signal, capture: true });

  input.addEventListener(
    'pointercancel',
    () => {
      held = false;
      wait();
    },
    { signal, capture: true },
  );

  signal.addEventListener('abort', () => {
    clearTimeout(timer);
  });

  return () => {
    waiting = true;
    wait();
  };
};
