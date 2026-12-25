import { isForField } from './spaceKey.ts';

const longestPause = 1000;

const isTyping = ({ key, ctrlKey, metaKey }: KeyboardEvent) => {
  const isCommand = ctrlKey || metaKey;
  const isText = key.length === 1 || ['Enter', 'Backspace'].includes(key);

  return isText && !isCommand;
};

/** Keeps what is typed for a comment that lost the cursor from running hotkeys, until a pause. */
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

  globalThis.addEventListener('keydown', ignore, listen);
  wait();
};
