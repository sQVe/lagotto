import { holds, typing } from '../spaceKey.ts';

interface Context {
  readonly diff: HTMLElement;
  readonly signal: AbortSignal;
  /** Copies what is selected in the diff, and says whether there was any. */
  readonly copy: () => boolean;
}

/** The diff whose selection was painted last. Only that one has its selected text marked. */
let latest: HTMLElement | undefined;

/** Has to know each time that a diff paints its selection, or has none. */
export const noteSelection = (diff: HTMLElement, isSelected: boolean): void => {
  if (isSelected) {
    latest = diff;
  } else if (latest === diff) {
    latest = undefined;
  }
};

const isCopy = ({ ctrlKey, metaKey, key }: KeyboardEvent) => {
  const isModified = ctrlKey || metaKey;

  return isModified && key.toLowerCase() === 'c';
};

// An open menu has no use for the key, unlike for Space.
const isForBrowser = (event: KeyboardEvent) =>
  holds(event, typing) || holds(event, 'dialog, [role="dialog"]');

const isDiff = (item: EventTarget) => item instanceof Element && item.matches('.diff');

/**
 * Copies what is selected in a diff on Ctrl+C, also after a click on a button took the focus. A diff
 * with the focus answers for itself, and otherwise the one that the reader selected in last.
 */
export const watchCopy = ({ diff, signal, copy }: Context): void => {
  // The window hears a key after the right-click menu, which copies for itself.
  globalThis.addEventListener(
    'keydown',
    (event) => {
      if (!isCopy(event) || event.defaultPrevented || isForBrowser(event)) {
        return;
      }

      const focused = event.composedPath().find(isDiff);
      const isOwn = (focused ?? latest ?? diff) === diff;
      const isOtherText = !focused && String(document.getSelection()) !== '';

      if (isOwn && !isOtherText && copy()) {
        event.preventDefault();
      }
    },
    { signal },
  );
};
