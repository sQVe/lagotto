/** About a second. */
const mostFrames = 60;

const isInField = (event: KeyboardEvent) => {
  // For a field in a shadow root, the target here is only the element around that root.
  const [target] = event.composedPath();

  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return target.isContentEditable || target.matches('input, textarea');
};

const isTyped = ({ key, ctrlKey, metaKey, altKey }: KeyboardEvent) => {
  const isModified = ctrlKey || metaKey || altKey;

  const isKept = key.length === 1 || key === 'Enter';

  return isKept && !isModified;
};

/**
 * Keeps what is typed from the page until what opens has the focus, and then types it there. Enter
 * is lost, and so is Space before any letter, because the reader has not seen yet what they would
 * run.
 */
export const holdKeys = (opened: () => HTMLElement | undefined): void => {
  const held: KeyboardEvent[] = [];
  const holding = new AbortController();

  const hold = (event: KeyboardEvent) => {
    // The reader went on to a field instead.
    if (isInField(event)) {
      holding.abort();
    }

    if (holding.signal.aborted || !isTyped(event)) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    const isFirstSpace = event.key === ' ' && held.length === 0;
    const runs = event.key === 'Enter' || isFirstSpace;

    if (!event.repeat && !runs) {
      held.push(event);
    }
  };

  const typeOnceOpen = (frames: number) => {
    if (holding.signal.aborted) {
      return;
    }

    const place = opened();

    if (!place && frames > 0) {
      requestAnimationFrame(() => {
        typeOnceOpen(frames - 1);
      });

      return;
    }

    holding.abort();

    for (const { key, shiftKey } of place ? held : []) {
      const press = { key, shiftKey, bubbles: true, cancelable: true, composed: true };

      place?.dispatchEvent(new KeyboardEvent('keydown', press));
    }
  };

  // The page root captures keys too, so this captures above it.
  globalThis.addEventListener('keydown', hold, { signal: holding.signal, capture: true });
  typeOnceOpen(mostFrames);
};
