import { isForField } from './spaceKey.ts';

const longestPause = 1000;

const isTyping = ({ key, ctrlKey, metaKey }: KeyboardEvent) => {
  const isCommand = ctrlKey || metaKey;
  const isText = key.length === 1 || ['Enter', 'Backspace'].includes(key);

  return isText && !isCommand;
};

/**
 * Keeps what is typed for a field that lost the cursor, or does not have it yet, from running
 * hotkeys. That ends with a pause, or when a field gets the cursor.
 */
export const ignoreTyping = (): void => {
  const ending = new AbortController();
  const listen = { signal: ending.signal, capture: true };
  let timer: ReturnType<typeof setTimeout> | undefined;

  const wait = () => {
    clearTimeout(timer);

    timer = setTimeout(() => {
      ending.abort();
    }, longestPause);
  };

  const ignore = (event: KeyboardEvent) => {
    if (isTyping(event) && !isForField(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      wait();
    }
  };

  const stop = ({ target }: Event) => {
    if (target instanceof Element && target.matches('input, textarea')) {
      ending.abort();
    }
  };

  globalThis.addEventListener('keydown', ignore, listen);
  globalThis.addEventListener('focusin', stop, listen);
  wait();
};
