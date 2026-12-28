import { isForField } from './spaceKey.ts';

const isSilent = (event: KeyboardEvent) => {
  const { key, altKey, ctrlKey, metaKey } = event;
  const isModified = altKey || ctrlKey || metaKey;
  const isSign = key.length === 1 && key !== ' ';

  return isSign && !isModified && !isForField(event);
};

/**
 * Keeps letters and signs from running anything, because speech input can press them by accident.
 * They reach no other listener, so nothing else has to know. The page is marked, so that no hint
 * shows a key that does nothing.
 */
export const silenceLetters = (signal: AbortSignal): void => {
  const { dataset } = document.documentElement;

  dataset['letters'] = 'off';

  signal.addEventListener('abort', () => {
    delete dataset['letters'];
  });

  globalThis.addEventListener(
    'keydown',
    (event) => {
      if (isSilent(event)) {
        event.stopImmediatePropagation();
      }
    },
    { signal, capture: true },
  );
};
