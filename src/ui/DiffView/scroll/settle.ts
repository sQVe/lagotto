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

  const press = (event: Event) => {
    held = !('button' in event) || event.button === 0;
    wait();
  };

  const release = () => {
    held = false;
    wait();
  };

  input.addEventListener('pointerdown', press, { signal, capture: true });
  input.addEventListener('pointerup', release, { signal, capture: true });
  input.addEventListener('pointercancel', release, { signal, capture: true });
  // A pointer let go in another window is never reported here.
  input.addEventListener('blur', release, { signal });

  signal.addEventListener('abort', () => {
    clearTimeout(timer);
  });

  return () => {
    waiting = true;
    wait();
  };
};
